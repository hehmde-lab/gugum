package com.gugum.familyservice.memory;

import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.stream.Collectors;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class MemoryService {

    private static final long DELETED_MEMORY_RETENTION_DAYS = 7;

    private final MemoryRepository memoryRepository;
    private final MemoryAssetRepository assetRepository;
    private final MediaStorage mediaStorage;
    private final CollectionAccessService collectionAccess;
    private final AlbumService albums;
    private final MediaPreviewService previews;
    private final FaceCommands faces;
    private final long maxUploadBytes;
    private final int maxPreviewFeedSize;
    private final int urlExpirySeconds;
    private final Semaphore uploadSlots = new Semaphore(3);

    @org.springframework.beans.factory.annotation.Autowired
    public MemoryService(
            MemoryRepository memoryRepository,
            MemoryAssetRepository assetRepository,
            MediaStorage mediaStorage,
            CollectionAccessService collectionAccess,
            AlbumService albums,
            MediaPreviewService previews,
            FaceCommands faces,
            @org.springframework.beans.factory.annotation.Value("${app.media.max-upload-bytes}")
                    long maxUploadBytes,
            @org.springframework.beans.factory.annotation.Value(
                            "${app.memory.preview-feed-max-size:60}")
                    int maxPreviewFeedSize,
            @org.springframework.beans.factory.annotation.Value(
                            "${app.media.url-expiry-seconds:900}")
                    int urlExpirySeconds) {
        this.memoryRepository = memoryRepository;
        this.assetRepository = assetRepository;
        this.mediaStorage = mediaStorage;
        this.collectionAccess = collectionAccess;
        this.albums = albums;
        this.previews = previews;
        this.faces = faces;
        this.maxUploadBytes = maxUploadBytes;
        this.maxPreviewFeedSize = Math.max(1, maxPreviewFeedSize);
        this.urlExpirySeconds = Math.max(1, urlExpirySeconds);
    }

    MemoryService(
            MemoryRepository memoryRepository,
            MemoryAssetRepository assetRepository,
            MediaStorage mediaStorage,
            CollectionAccessService collectionAccess,
            AlbumService albums,
            long maxUploadBytes) {
        this(
                memoryRepository,
                assetRepository,
                mediaStorage,
                collectionAccess,
                albums,
                null,
                null,
                maxUploadBytes,
                60,
                900);
    }

    MemoryService(
            MemoryRepository memoryRepository,
            MemoryAssetRepository assetRepository,
            MediaStorage mediaStorage,
            CollectionAccessService collectionAccess,
            AlbumService albums,
            MediaPreviewService previews,
            long maxUploadBytes,
            int maxPreviewFeedSize) {
        this(
                memoryRepository,
                assetRepository,
                mediaStorage,
                collectionAccess,
                albums,
                previews,
                null,
                maxUploadBytes,
                maxPreviewFeedSize,
                900);
    }

    public MemoryResponse create(
            Long collectionId, Long albumId, String title, String description, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        return toBrowseResponse(
                saveMemory(collectionId, albumId, title, description, actor), List.of());
    }

    @Transactional
    public InitialUploadResponse initiateMemoryUpload(
            Long collectionId, InitialUploadRequest request, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        ensureSupportedMedia(request.contentType(), request.sizeBytes());
        Memory memory =
                saveMemory(
                        collectionId,
                        request.albumId(),
                        request.title(),
                        request.description(),
                        actor);
        MemoryAsset asset =
                MemoryAsset.initialUpload(
                        memory.getId(),
                        request.filename(),
                        request.contentType(),
                        request.sizeBytes());
        asset.setFileModifiedAt(request.fileModifiedAt());
        assetRepository.save(asset);
        return new InitialUploadResponse(memory.getId(), asset.getId());
    }

    private Memory saveMemory(
            Long collectionId, Long albumId, String title, String description, RequestActor actor) {
        Long persistedAlbumId = albums.requireInCollection(collectionId, albumId, actor);
        return memoryRepository.save(
                new Memory(
                        collectionId,
                        persistedAlbumId,
                        title,
                        description,
                        actor.email(),
                        actor.role().name()));
    }

    public List<MemoryResponse> list(Long collectionId, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        return memoryRepository.findActiveByCollectionOrderByMemoryDate(collectionId).stream()
                .map(
                        memory ->
                                toBrowseResponse(
                                        memory,
                                        assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(
                                                memory.getId())))
                .toList();
    }

    public MemoryDates.CalendarRange dateBounds(
            Long collectionId, ZoneId viewer, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        LocalDate from = null;
        LocalDate to = null;
        for (var group : memoryRepository.dateExtremes(collectionId)) {
            ZoneId zone = group.getWall() ? ZoneOffset.UTC : viewer;
            var earliest = LocalDate.ofInstant(Instant.from(group.getEarliest()), zone);
            var latest = LocalDate.ofInstant(Instant.from(group.getLatest()), zone);
            if (from == null || earliest.isBefore(from)) from = earliest;
            if (to == null || latest.isAfter(to)) to = latest;
        }
        return new MemoryDates.CalendarRange(from, to);
    }

    public List<MemoryResponse> latest(
            Long collectionId, Long externalAlbumId, RequestActor actor) {
        return latest(collectionId, externalAlbumId, MemoryDates.ALL, actor);
    }

    public List<MemoryResponse> latest(
            Long collectionId, Long externalAlbumId, MemoryDates.Bounds dates, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        Long albumId =
                externalAlbumId == null
                        ? null
                        : externalAlbumId == AlbumService.NO_ALBUM_ID
                                ? albums.noAlbumId(collectionId)
                                : externalAlbumId;
        List<MemoryRepository.MemoryLatestProjection> latest =
                memoryRepository.findLatestPreviewItems(collectionId, albumId, dates);
        if (latest.isEmpty()) return List.of();
        List<Long> memoryIds =
                latest.stream().map(MemoryRepository.MemoryLatestProjection::getMemoryId).toList();
        Map<Long, MemoryAssetRepository.MemoryPreviewAssetProjection> previews =
                new LinkedHashMap<>();
        for (MemoryAssetRepository.MemoryPreviewAssetProjection preview :
                assetRepository.findFirstReadyPreviewByMemoryIds(memoryIds)) {
            previews.put(preview.getMemoryId(), preview);
        }
        Map<Long, List<Long>> albumIds = externalAlbumIds(memoryIds);
        return latest.stream()
                .map(
                        memory ->
                                new MemoryResponse(
                                        memory.getMemoryId(),
                                        albumIds.getOrDefault(memory.getMemoryId(), List.of()),
                                        memory.getTitle(),
                                        memory.getDescription(),
                                        memory.getCreatedByEmail(),
                                        memory.getCreatedAt(),
                                        memory.getFileModifiedAt(),
                                        memory.getCapturedAt(),
                                        memory.getCaptureTimeUnzoned(),
                                        previewAsset(previews.get(memory.getMemoryId()))))
                .toList();
    }

    public List<MemoryResponse> latest(Long collectionId, RequestActor actor) {
        return latest(collectionId, null, actor);
    }

    public MemoryResponse get(
            Long collectionId, Long memoryId, String selectedAssetId, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        Memory memory = memoryInCollection(collectionId, memoryId);
        return toFocusedResponse(
                memory,
                assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memoryId),
                selectedAssetId);
    }

    public MemoryResponse get(Long collectionId, Long memoryId, RequestActor actor) {
        return get(collectionId, memoryId, null, actor);
    }

    public MemoryPreviewChunkResponse previews(
            Long collectionId,
            Long externalAlbumId,
            MemoryPreviewMediaType mediaType,
            String cursor,
            int requestedSize,
            RequestActor actor) {
        return previews(
                collectionId,
                externalAlbumId,
                mediaType,
                cursor,
                requestedSize,
                MemoryDates.ALL,
                actor);
    }

    public MemoryPreviewChunkResponse previews(
            Long collectionId,
            Long externalAlbumId,
            MemoryPreviewMediaType mediaType,
            String cursor,
            int requestedSize,
            MemoryDates.Bounds dates,
            RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        int chunkSize = Math.min(Math.max(1, requestedSize), maxPreviewFeedSize);
        PreviewCursor decodedCursor =
                cursor == null || cursor.isBlank() ? null : PreviewCursor.decode(cursor);
        Long albumId =
                externalAlbumId == null
                        ? null
                        : externalAlbumId == AlbumService.NO_ALBUM_ID
                                ? albums.noAlbumId(collectionId)
                                : externalAlbumId;
        String mediaPrefix =
                mediaType == null || mediaType == MemoryPreviewMediaType.ALL
                        ? null
                        : mediaType == MemoryPreviewMediaType.IMAGE ? "image/" : "video/";
        List<MemoryRepository.MemoryPreviewProjection> loaded =
                memoryRepository.findPreviewItems(
                        collectionId,
                        dates,
                        albumId,
                        mediaPrefix,
                        decodedCursor != null,
                        decodedCursor == null ? Instant.EPOCH : decodedCursor.createdAt(),
                        decodedCursor == null ? 0L : decodedCursor.memoryId(),
                        decodedCursor == null ? Instant.EPOCH : decodedCursor.assetCreatedAt(),
                        decodedCursor == null ? "" : decodedCursor.assetId(),
                        chunkSize + 1);
        boolean hasMore = loaded.size() > chunkSize;
        List<MemoryRepository.MemoryPreviewProjection> page =
                hasMore ? loaded.subList(0, chunkSize) : loaded;
        Map<Long, List<Long>> albumIds =
                externalAlbumIds(
                        page.stream()
                                .map(MemoryRepository.MemoryPreviewProjection::getMemoryId)
                                .distinct()
                                .toList());
        List<MemoryPreviewItemResponse> items =
                page.stream()
                        .map(
                                item ->
                                        new MemoryPreviewItemResponse(
                                                new MemoryResponse(
                                                        item.getMemoryId(),
                                                        albumIds.getOrDefault(
                                                                item.getMemoryId(), List.of()),
                                                        item.getTitle(),
                                                        item.getDescription(),
                                                        item.getCreatedByEmail(),
                                                        item.getCreatedAt(),
                                                        item.getFileModifiedAt(),
                                                        item.getCapturedAt(),
                                                        item.getCaptureTimeUnzoned(),
                                                        previewAsset(item)),
                                                item.getAssetId()))
                        .toList();
        long totalItems =
                memoryRepository.countReadyPreviewItems(collectionId, dates, albumId, mediaPrefix)
                        + memoryRepository.countTextOnlyPreviewItems(
                                collectionId, dates, albumId, mediaPrefix);
        String nextCursor = hasMore ? PreviewCursor.from(page.getLast()).encode() : null;
        return new MemoryPreviewChunkResponse(items, nextCursor, hasMore, totalItems);
    }

    public List<Long> selectionIds(Long collectionId, Long externalAlbumId, RequestActor actor) {
        return selectionIds(collectionId, externalAlbumId, MemoryDates.ALL, actor);
    }

    public List<Long> selectionIds(
            Long collectionId, Long externalAlbumId, MemoryDates.Bounds dates, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        Long albumId =
                externalAlbumId != null && externalAlbumId == AlbumService.NO_ALBUM_ID
                        ? albums.noAlbumId(collectionId)
                        : externalAlbumId;
        return memoryRepository.findActiveIdsByCollection(collectionId, albumId, dates);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public DeletedMemoryPage deletedPage(
            Long collectionId, int page, int size, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        if (page < 0 || size < 1 || size > 60 || (long) page * size > Integer.MAX_VALUE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        var result =
                memoryRepository.deletedPage(
                        collectionId, Instant.now(), PageRequest.of(page, size));
        if (result.isEmpty())
            return new DeletedMemoryPage(List.of(), page, size, result.getTotalElements(), false);
        var ids = result.stream().map(Memory::getId).toList();
        var memberships = externalAlbumIds(ids);
        var assets =
                assetRepository.findAllByMemoryIdInOrderByCreatedAtAscIdAsc(ids).stream()
                        .collect(Collectors.groupingBy(MemoryAsset::getMemoryId));
        var items =
                result.stream()
                        .map(
                                memory ->
                                        toDeletedResponse(
                                                memory,
                                                memberships.get(memory.getId()),
                                                assets.getOrDefault(memory.getId(), List.of())))
                        .toList();
        return new DeletedMemoryPage(
                items, page, size, result.getTotalElements(), result.hasNext());
    }

    public List<DeletedMemorySelection> deletedSelection(Long collectionId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        return memoryRepository.deletedSelection(collectionId, Instant.now());
    }

    public List<DeletedMemoryResponse> listDeleted(Long collectionId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        return memoryRepository
                .findAllByCollectionIdAndDeletedAtIsNotNullOrderByDeletedAtDesc(collectionId)
                .stream()
                .map(
                        memory ->
                                toDeletedResponse(
                                        memory,
                                        albums.externalIds(
                                                memory.getCollectionId(), memory.getAlbumIds()),
                                        assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(
                                                memory.getId())))
                .toList();
    }

    @Transactional
    public MemoryResponse update(
            Long collectionId,
            Long memoryId,
            String title,
            String description,
            RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = memoryInCollection(collectionId, memoryId);
        memory.updateDetails(title, description);
        Memory updated = memoryRepository.save(memory);
        return toBrowseResponse(
                updated, assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memoryId));
    }

    @Transactional
    public MemoryResponse updateAlbumMembership(
            Long collectionId,
            Long memoryId,
            Long targetAlbumId,
            AlbumMembershipOperation operation,
            RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory =
                memoryRepository
                        .lockForMembershipChange(collectionId, memoryId)
                        .orElseThrow(MemoryNotFoundException::new);
        Long target = albums.requireInCollection(collectionId, targetAlbumId, actor);
        Long noAlbum = albums.noAlbumId(collectionId);

        switch (operation) {
            case ADD -> memory.addAlbum(target, noAlbum);
            case MOVE -> memory.replaceAlbumIds(Set.of(target));
            case REMOVE_FROM_ALBUM -> {
                Set<Long> memberships = new LinkedHashSet<>(memory.getAlbumIds());
                if (target.equals(noAlbum) || !memberships.remove(target)) {
                    throw new InvalidAlbumMembershipException(
                            "Memory is not assigned to this album");
                }
                if (memberships.isEmpty()) memberships.add(noAlbum);
                memory.replaceAlbumIds(memberships);
            }
        }

        return toBrowseResponse(
                memoryRepository.save(memory),
                assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memoryId));
    }

    public UploadUrlResponse initiateUpload(
            Long collectionId, Long memoryId, UploadRequest request, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = memoryInCollection(collectionId, memoryId);
        ensureSupportedMedia(request.contentType(), request.sizeBytes());
        MemoryAsset asset =
                new MemoryAsset(
                        memory.getId(),
                        request.filename(),
                        request.contentType(),
                        request.sizeBytes());
        asset.setFileModifiedAt(request.fileModifiedAt());
        assetRepository.save(asset);
        Instant issuedAt = Instant.now();
        String path =
                "/api/collections/"
                        + collectionId
                        + "/memories/"
                        + memoryId
                        + "/assets/"
                        + asset.getId()
                        + "/upload";
        return new UploadUrlResponse(
                asset.getId(), path, "PUT", issuedAt.plusSeconds(urlExpirySeconds));
    }

    @Transactional
    public void upload(
            Long collectionId,
            Long memoryId,
            String assetId,
            long contentLength,
            InputStream input,
            RequestActor actor)
            throws IOException {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = requireUploadTarget(collectionId, memoryId);
        if (!uploadSlots.tryAcquire()) throw new UploadCapacityException();
        try {
            MemoryAsset asset =
                    assetRepository
                            .lockByIdAndMemoryId(assetId, memoryId)
                            .orElseThrow(MemoryAssetNotFoundException::new);
            if (asset.getStatus() != MemoryAssetStatus.PENDING_UPLOAD) {
                throw new InvalidAssetStateException("Media has already been uploaded");
            }
            if (contentLength != asset.getExpectedSizeBytes()
                    || contentLength <= 0
                    || contentLength > maxUploadBytes) {
                throw new InvalidAssetStateException(
                        "Upload length does not match the expected size");
            }
            String finalKey = asset.getObjectKey() + ".ready-" + UUID.randomUUID();
            BoundedUploadStream bounded = new BoundedUploadStream(input, contentLength);
            try {
                mediaStorage.put(finalKey, bounded, contentLength, asset.getContentType());
                if (bounded.remaining != 0 || input.read() != -1) {
                    throw new InvalidAssetStateException(
                            "Upload body does not match the expected size");
                }
                asset.setMetadata(bounded.sample.extract());
                if (asset.isInitialDraft()) memory.setInitialFileDates(asset);
                asset.setObjectKey(finalKey);
                asset.markReady(contentLength, asset.getContentType());
                assetRepository.save(asset);
                assetRepository.recordDigest(assetId, bounded.digest.digest());
            } catch (RuntimeException | IOException exception) {
                try {
                    mediaStorage.delete(finalKey);
                } catch (RuntimeException cleanupFailure) {
                    exception.addSuppressed(cleanupFailure);
                }
                throw exception;
            }
            if (previews != null) {
                if (org.springframework.transaction.support.TransactionSynchronizationManager
                        .isSynchronizationActive()) {
                    org.springframework.transaction.support.TransactionSynchronizationManager
                            .registerSynchronization(
                                    new org.springframework.transaction.support
                                            .TransactionSynchronization() {
                                        @Override
                                        public void afterCommit() {
                                            previews.enqueue(asset.getId());
                                        }
                                    });
                } else {
                    previews.enqueue(asset.getId());
                }
            }
        } finally {
            uploadSlots.release();
        }
    }

    record UploadedPhoto(CaptureMetadata metadata, byte[] digest) {}

    UploadedPhoto streamPhoto(String key, String type, long size, InputStream input)
            throws IOException {
        if (!uploadSlots.tryAcquire()) throw new UploadCapacityException();
        try {
            BoundedUploadStream bounded = new BoundedUploadStream(input, size);
            mediaStorage.put(key, bounded, size, type);
            if (bounded.remaining != 0 || input.read() != -1)
                throw new InvalidAssetStateException("Unexpected upload length");
            return new UploadedPhoto(bounded.sample.extract(), bounded.digest.digest());
        } finally {
            uploadSlots.release();
        }
    }

    private static final class BoundedUploadStream extends FilterInputStream {
        private long remaining;
        private final UploadSample sample;
        private final MessageDigest digest;
        private final long deadline =
                System.nanoTime() + java.util.concurrent.TimeUnit.MINUTES.toNanos(30);

        private BoundedUploadStream(InputStream input, long size) {
            super(input);
            this.remaining = size;
            this.sample = new UploadSample(size);
            try {
                this.digest = MessageDigest.getInstance("SHA-256");
            } catch (NoSuchAlgorithmException impossible) {
                throw new IllegalStateException("SHA-256 unavailable", impossible);
            }
        }

        @Override
        public int read() throws IOException {
            checkDeadline();
            if (remaining == 0) return -1;
            int value = in.read();
            if (value != -1) {
                sample.accept((byte) value);
                digest.update((byte) value);
                remaining--;
            }
            return value;
        }

        @Override
        public int read(byte[] bytes, int offset, int length) throws IOException {
            checkDeadline();
            if (length == 0) return 0;
            if (remaining == 0) return -1;
            int count = in.read(bytes, offset, (int) Math.min(remaining, length));
            if (count > 0) {
                sample.accept(bytes, offset, count);
                digest.update(bytes, offset, count);
                remaining -= count;
            }
            return count;
        }

        private void checkDeadline() throws IOException {
            if (System.nanoTime() - deadline >= 0)
                throw new IOException("Upload exceeded the allowed time");
        }
    }

    public MemoryAssetResponse completeUpload(
            Long collectionId, Long memoryId, String assetId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        requireUploadTarget(collectionId, memoryId);
        MemoryAsset asset =
                assetRepository
                        .findByIdAndMemoryId(assetId, memoryId)
                        .orElseThrow(MemoryAssetNotFoundException::new);
        if (asset.getStatus() == MemoryAssetStatus.READY) {
            return toBrowseAssetResponse(asset);
        }
        throw new InvalidAssetStateException("Media upload has not completed");
    }

    public DownloadUrlResponse downloadUrl(
            Long collectionId, Long memoryId, String assetId, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        memoryInCollection(collectionId, memoryId);
        MemoryAsset asset =
                assetRepository
                        .findByIdAndMemoryId(assetId, memoryId)
                        .orElseThrow(MemoryAssetNotFoundException::new);
        if (asset.getStatus() != MemoryAssetStatus.READY) {
            throw new InvalidAssetStateException("Media is not ready to download");
        }
        Instant issuedAt = Instant.now();
        return new DownloadUrlResponse(
                mediaStorage.createDownloadUrl(asset.getObjectKey(), asset.getOriginalFilename()),
                issuedAt.plusSeconds(urlExpirySeconds));
    }

    public List<ArchiveAsset> archiveAssets(
            Long collectionId, List<Long> memoryIds, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        List<ArchiveAsset> assets =
                new LinkedHashSet<>(memoryIds)
                        .stream()
                                .map(memoryId -> memoryInCollection(collectionId, memoryId))
                                .flatMap(
                                        memory ->
                                                assetRepository
                                                        .findAllByMemoryIdOrderByCreatedAtAsc(
                                                                memory.getId())
                                                        .stream())
                                .filter(asset -> asset.getStatus() == MemoryAssetStatus.READY)
                                .map(
                                        asset ->
                                                new ArchiveAsset(
                                                        asset.getObjectKey(),
                                                        asset.getOriginalFilename()))
                                .toList();
        if (assets.isEmpty()) {
            throw new InvalidAssetStateException("No selected media is ready to download");
        }
        return assets;
    }

    public void writeArchive(List<ArchiveAsset> assets, OutputStream output) throws IOException {
        try (ZipOutputStream archive = new ZipOutputStream(output)) {
            archive.setLevel(Deflater.NO_COMPRESSION);
            int index = 1;
            for (ArchiveAsset asset : assets) {
                archive.putNextEntry(
                        new ZipEntry(
                                String.format(
                                        "%03d-%s",
                                        index++, safeArchiveFilename(asset.filename()))));
                try (InputStream media = mediaStorage.open(asset.objectKey())) {
                    media.transferTo(archive);
                }
                archive.closeEntry();
            }
        }
    }

    @Transactional
    public void trash(Long collectionId, List<Long> memoryIds, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        faces.lockCollection(collectionId);
        var ids = memoryIds.stream().distinct().toList();
        var targets = memoryRepository.lockTrashTargets(collectionId, ids);
        if (targets.size() != ids.size()) throw new MemoryNotFoundException();

        // A retry after a lost response must preserve the original audit and purge deadline.
        var active =
                targets.stream()
                        .filter(target -> !target.getDeleted())
                        .map(MemoryRepository.TrashTarget::getId)
                        .toList();
        if (active.isEmpty()) return;
        Instant deletedAt = Instant.now();
        int moved =
                memoryRepository.trash(
                        collectionId,
                        active,
                        actor.email(),
                        deletedAt,
                        deletedAt.plus(DELETED_MEMORY_RETENTION_DAYS, ChronoUnit.DAYS));
        if (moved != active.size()) throw new MemoryNotFoundException();
        // Bulk updates bypass the single-memory save event.
        faces.clearScans(collectionId, active);
    }

    @Transactional
    public void delete(Long collectionId, Long memoryId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = memoryInCollection(collectionId, memoryId);
        Instant deletedAt = Instant.now();
        memory.moveToDeleted(
                actor.email(),
                deletedAt,
                deletedAt.plus(DELETED_MEMORY_RETENTION_DAYS, ChronoUnit.DAYS));
        memoryRepository.save(memory);
    }

    @Transactional
    public MemoryResponse restore(Long collectionId, Long memoryId, RequestActor actor) {
        return restore(collectionId, memoryId, null, actor);
    }

    @Transactional
    public MemoryResponse restore(
            Long collectionId, Long memoryId, Instant expectedDeletedAt, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        // Visibility changes serialize on the collection before locking individual memories.
        faces.lockCollection(collectionId);
        Memory memory = lockDeletedMemory(collectionId, memoryId, expectedDeletedAt);
        if (!memory.getPurgeAt().isAfter(Instant.now())) {
            throw new DeletedMemoryExpiredException();
        }
        if (memory.getAlbumIds().isEmpty()) {
            memory.replaceAlbumIds(Set.of(albums.noAlbumId(collectionId)));
        }
        memory.restore();
        return toBrowseResponse(
                memoryRepository.save(memory),
                assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memoryId));
    }

    @Transactional
    public void permanentlyDelete(Long collectionId, Long memoryId, RequestActor actor) {
        permanentlyDelete(collectionId, memoryId, null, actor);
    }

    @Transactional
    public void permanentlyDelete(
            Long collectionId, Long memoryId, Instant expectedDeletedAt, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        deletePermanently(lockDeletedMemory(collectionId, memoryId, expectedDeletedAt));
    }

    @Transactional
    public void purgeExpired(Long memoryId, Instant cleanupTime) {
        Memory memory =
                memoryRepository
                        .findLockedByIdAndDeletedAtIsNotNull(memoryId)
                        .orElseThrow(MemoryNotFoundException::new);
        if (memory.getPurgeAt().isAfter(cleanupTime)) {
            return;
        }
        deletePermanently(memory);
    }

    @Transactional
    public void expirePendingUpload(String assetId, Long memoryId, Instant cutoff) {
        assetRepository
                .lockByIdAndMemoryId(assetId, memoryId)
                .ifPresent(
                        asset -> {
                            if (asset.getStatus() != MemoryAssetStatus.PENDING_UPLOAD) return;
                            if (asset.isInitialDraft() && asset.getCreatedAt().isBefore(cutoff)) {
                                expireInitialDraft(memoryId, cutoff, asset);
                            } else if (asset.getObjectKey()
                                            .endsWith(MemoryAsset.MANAGED_PENDING_SUFFIX)
                                    && asset.getCreatedAt().isBefore(cutoff)) {
                                assetRepository.delete(asset);
                            }
                        });
    }

    // The asset lock serializes expiry with PUT. Never delete existing memories or stored objects.
    private void expireInitialDraft(Long memoryId, Instant cutoff, MemoryAsset asset) {
        if (asset.getUploadedSizeBytes() != null
                || asset.getPreviewStatus() != PreviewStatus.NOT_REQUESTED
                || asset.getPreviewSmallObjectKey() != null
                || asset.getPreviewMediumObjectKey() != null) return;
        Memory draft = memoryRepository.lockActiveById(memoryId).orElse(null);
        if (draft == null || !draft.getCreatedAt().isBefore(cutoff)) return;
        List<MemoryAsset> assets = assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memoryId);
        if (assets.size() != 1 || !assets.getFirst().getId().equals(asset.getId())) return;
        assetRepository.delete(asset);
        memoryRepository.delete(draft);
    }

    private void ensureSupportedMedia(String contentType, long sizeBytes) {
        if (sizeBytes > maxUploadBytes) {
            throw new InvalidAssetStateException("Media exceeds the configured upload size limit");
        }
        if (!contentType.startsWith("image/") && !contentType.startsWith("video/")) {
            throw new InvalidAssetStateException("Only image and video uploads are supported");
        }
    }

    private MemoryResponse toFocusedResponse(
            Memory memory, List<MemoryAsset> assets, String selectedAssetId) {
        MemoryAsset selected =
                selectedAssetId == null
                        ? assets.stream()
                                .filter(asset -> asset.getStatus() == MemoryAssetStatus.READY)
                                .findFirst()
                                .orElse(null)
                        : assets.stream()
                                .filter(asset -> selectedAssetId.equals(asset.getId()))
                                .findFirst()
                                .orElse(null);
        return new MemoryResponse(
                memory.getId(),
                albums.externalIds(memory.getCollectionId(), memory.getAlbumIds()),
                memory.getTitle(),
                memory.getDescription(),
                memory.getCreatedByEmail(),
                memory.getCreatedAt(),
                memory.getFileModifiedAt(),
                memory.getCapturedAt(),
                memory.getCaptureTimeUnzoned(),
                assets.stream()
                        .map(
                                asset ->
                                        asset == selected
                                                        && asset.getStatus()
                                                                == MemoryAssetStatus.READY
                                                ? toFocusedAssetResponse(asset)
                                                : toBrowseAssetResponse(asset))
                        .toList());
    }

    private MemoryResponse toBrowseResponse(Memory memory, List<MemoryAsset> assets) {
        return new MemoryResponse(
                memory.getId(),
                albums.externalIds(memory.getCollectionId(), memory.getAlbumIds()),
                memory.getTitle(),
                memory.getDescription(),
                memory.getCreatedByEmail(),
                memory.getCreatedAt(),
                memory.getFileModifiedAt(),
                memory.getCapturedAt(),
                memory.getCaptureTimeUnzoned(),
                assets.stream().map(this::toBrowseAssetResponse).toList());
    }

    private MemoryAssetResponse toFocusedAssetResponse(MemoryAsset asset) {
        Instant issuedAt = Instant.now();
        String viewUrl = mediaStorage.createViewUrl(asset.getObjectKey());
        PreviewStatus previewStatus =
                asset.getPreviewStatus() == null
                        ? PreviewStatus.NOT_REQUESTED
                        : asset.getPreviewStatus();
        String previewUrl =
                previewStatus == PreviewStatus.READY && asset.getPreviewSmallObjectKey() != null
                        ? mediaStorage.createViewUrl(asset.getPreviewSmallObjectKey())
                        : null;
        return new MemoryAssetResponse(
                asset.getId(),
                asset.getOriginalFilename(),
                asset.getContentType(),
                asset.getUploadedSizeBytes() == null
                        ? asset.getExpectedSizeBytes()
                        : asset.getUploadedSizeBytes(),
                asset.getStatus(),
                viewUrl,
                null,
                previewUrl,
                previewStatus,
                issuedAt.plusSeconds(urlExpirySeconds),
                previewUrl == null ? null : issuedAt.plusSeconds(urlExpirySeconds),
                asset.getFileModifiedAt(),
                asset.getMetadata());
    }

    private MemoryAssetResponse toBrowseAssetResponse(MemoryAsset asset) {
        PreviewStatus previewStatus =
                asset.getPreviewStatus() == null
                        ? PreviewStatus.NOT_REQUESTED
                        : asset.getPreviewStatus();
        String previewUrl =
                previewStatus == PreviewStatus.READY && asset.getPreviewSmallObjectKey() != null
                        ? mediaStorage.createViewUrl(asset.getPreviewSmallObjectKey())
                        : null;
        return new MemoryAssetResponse(
                asset.getId(),
                asset.getOriginalFilename(),
                asset.getContentType(),
                asset.getUploadedSizeBytes() == null
                        ? asset.getExpectedSizeBytes()
                        : asset.getUploadedSizeBytes(),
                asset.getStatus(),
                null,
                null,
                previewUrl,
                previewStatus,
                null,
                previewUrl == null ? null : Instant.now().plusSeconds(urlExpirySeconds),
                asset.getFileModifiedAt(),
                asset.getMetadata());
    }

    private List<MemoryAssetResponse> previewAsset(
            MemoryAssetRepository.MemoryPreviewAssetProjection asset) {
        if (asset == null) return List.of();
        PreviewStatus status =
                asset.getPreviewStatus() == null
                        ? PreviewStatus.NOT_REQUESTED
                        : PreviewStatus.valueOf(asset.getPreviewStatus());
        String previewUrl =
                status == PreviewStatus.READY && asset.getPreviewObjectKey() != null
                        ? mediaStorage.createViewUrl(asset.getPreviewObjectKey())
                        : null;
        return List.of(
                new MemoryAssetResponse(
                        asset.getId(),
                        asset.getFilename(),
                        asset.getContentType(),
                        asset.getSizeBytes(),
                        MemoryAssetStatus.READY,
                        null,
                        null,
                        previewUrl,
                        status,
                        null,
                        previewUrl == null ? null : Instant.now().plusSeconds(urlExpirySeconds),
                        null,
                        null));
    }

    private List<MemoryAssetResponse> previewAsset(MemoryRepository.MemoryPreviewProjection asset) {
        if (asset.getAssetId() == null) return List.of();
        PreviewStatus status =
                asset.getPreviewStatus() == null
                        ? PreviewStatus.NOT_REQUESTED
                        : PreviewStatus.valueOf(asset.getPreviewStatus());
        String previewUrl =
                status == PreviewStatus.READY && asset.getPreviewObjectKey() != null
                        ? mediaStorage.createViewUrl(asset.getPreviewObjectKey())
                        : null;
        return List.of(
                new MemoryAssetResponse(
                        asset.getAssetId(),
                        asset.getFilename(),
                        asset.getContentType(),
                        asset.getSizeBytes(),
                        MemoryAssetStatus.READY,
                        null,
                        null,
                        previewUrl,
                        status,
                        null,
                        previewUrl == null ? null : Instant.now().plusSeconds(urlExpirySeconds),
                        null,
                        null));
    }

    Map<Long, List<Long>> externalAlbumIds(List<Long> memoryIds) {
        if (memoryIds.isEmpty()) return Map.of();
        Map<Long, List<Long>> result = new LinkedHashMap<>();
        for (Long memoryId : memoryIds) result.put(memoryId, new ArrayList<>());
        for (MemoryRepository.MemoryAlbumMembershipProjection membership :
                memoryRepository.findAlbumMembershipsByMemoryIds(memoryIds)) {
            result.computeIfAbsent(membership.getMemoryId(), ignored -> new ArrayList<>())
                    .add(
                            membership.getNoAlbum()
                                    ? AlbumService.NO_ALBUM_ID
                                    : membership.getAlbumId());
        }
        result.values().forEach(ids -> ids.sort(Long::compareTo));
        return result;
    }

    private DeletedMemoryResponse toDeletedResponse(
            Memory memory, List<Long> albumIds, List<MemoryAsset> assets) {
        return new DeletedMemoryResponse(
                memory.getId(),
                albumIds,
                memory.getTitle(),
                memory.getDescription(),
                memory.getCreatedByEmail(),
                memory.getCreatedAt(),
                memory.getFileModifiedAt(),
                memory.getCapturedAt(),
                memory.getCaptureTimeUnzoned(),
                memory.getDeletedByEmail(),
                memory.getDeletedAt(),
                memory.getPurgeAt(),
                assets.stream().map(this::toBrowseAssetResponse).toList());
    }

    private Memory memoryInCollection(Long collectionId, Long memoryId) {
        Memory memory =
                memoryRepository
                        .findByIdAndDeletedAtIsNull(memoryId)
                        .orElseThrow(MemoryNotFoundException::new);
        if (!collectionId.equals(memory.getCollectionId())) {
            throw new MemoryNotFoundException();
        }
        return memory;
    }

    private Memory requireUploadTarget(Long collectionId, Long memoryId) {
        return memoryRepository
                .findUploadTargetByIdAndDeletedAtIsNull(memoryId)
                .filter(memory -> collectionId.equals(memory.getCollectionId()))
                .orElseThrow(MemoryNotFoundException::new);
    }

    private Memory lockDeletedMemory(Long collectionId, Long memoryId, Instant expectedDeletedAt) {
        Memory memory =
                memoryRepository
                        .findLockedByCollectionIdAndIdAndDeletedAtIsNotNull(collectionId, memoryId)
                        .orElseThrow(MemoryNotFoundException::new);
        if (expectedDeletedAt != null && !expectedDeletedAt.equals(memory.getDeletedAt())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        return memory;
    }

    private void deletePermanently(Memory memory) {
        List<MemoryAsset> assets =
                assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memory.getId());
        for (MemoryAsset asset : assets) {
            mediaStorage.delete(asset.getObjectKey());
            mediaStorage.delete(
                    asset.getPreviewSmallObjectKey() == null
                            ? asset.getObjectKey() + ".preview-480.webp"
                            : asset.getPreviewSmallObjectKey());
            mediaStorage.delete(
                    asset.getPreviewMediumObjectKey() == null
                            ? asset.getObjectKey() + ".preview-1280.webp"
                            : asset.getPreviewMediumObjectKey());
        }
        assetRepository.deleteAllByMemoryId(memory.getId());
        memoryRepository.delete(memory);
    }

    private String safeArchiveFilename(String filename) {
        return filename.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_");
    }

    record ArchiveAsset(String objectKey, String filename) {}

    static class MemoryNotFoundException extends RuntimeException {}

    static class MemoryAssetNotFoundException extends RuntimeException {}

    static class InvalidAssetStateException extends RuntimeException {
        InvalidAssetStateException(String message) {
            super(message);
        }
    }

    static class UploadCapacityException extends RuntimeException {}

    static class InvalidAlbumMembershipException extends RuntimeException {
        InvalidAlbumMembershipException(String message) {
            super(message);
        }
    }

    static class DeletedMemoryExpiredException extends RuntimeException {}

    static class InvalidPreviewCursorException extends RuntimeException {}

    private record PreviewCursor(
            Instant createdAt, long memoryId, Instant assetCreatedAt, String assetId) {
        static PreviewCursor from(MemoryRepository.MemoryPreviewProjection item) {
            return new PreviewCursor(
                    Instant.from(item.getMemoryDateUtc()),
                    item.getMemoryId(),
                    item.getAssetCreatedAt(),
                    item.getAssetId() == null ? "" : item.getAssetId());
        }

        String encode() {
            return Base64.getUrlEncoder()
                    .withoutPadding()
                    .encodeToString(
                            (createdAt + "|" + memoryId + "|" + assetCreatedAt + "|" + assetId)
                                    .getBytes(StandardCharsets.UTF_8));
        }

        static PreviewCursor decode(String value) {
            try {
                String[] fields =
                        new String(Base64.getUrlDecoder().decode(value), StandardCharsets.UTF_8)
                                .split("\\|", -1);
                if (fields.length != 4) throw new IllegalArgumentException();
                return new PreviewCursor(
                        Instant.parse(fields[0]),
                        Long.parseLong(fields[1]),
                        Instant.parse(fields[2]),
                        fields[3]);
            } catch (IllegalArgumentException exception) {
                throw new InvalidPreviewCursorException();
            }
        }
    }
}
