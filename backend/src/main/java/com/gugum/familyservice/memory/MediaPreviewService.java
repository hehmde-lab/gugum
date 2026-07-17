package com.gugum.familyservice.memory;

import com.gugum.familyservice.media.MediaStorage;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Generates private, bounded WebP browse variants while leaving originals untouched. */
@Service
public class MediaPreviewService {
    private static final String WEBP = "image/webp";
    private final MemoryAssetRepository assets;
    private final MediaStorage storage;
    private final long maxSourceBytes;
    private final Duration timeout;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(Thread.ofVirtual().name("gugum-preview-", 0).factory());
    private final AtomicBoolean backfillRunning = new AtomicBoolean();

    public MediaPreviewService(MemoryAssetRepository assets, MediaStorage storage,
            @Value("${app.media.preview.max-source-bytes:1073741824}") long maxSourceBytes,
            @Value("${app.media.preview.timeout-seconds:60}") long timeoutSeconds) {
        this.assets = assets;
        this.storage = storage;
        this.maxSourceBytes = maxSourceBytes;
        this.timeout = Duration.ofSeconds(Math.max(1, timeoutSeconds));
    }

    /** Upload completion never waits for resize or poster extraction. */
    public void enqueue(String assetId) {
        worker.execute(() -> process(assetId));
    }

    @PreDestroy
    void stop() { worker.shutdown(); }

    /** A single job per interval provides resumable, CPU-safe backfill on a home server. */
    @Scheduled(fixedDelayString = "${app.media.preview.backfill-interval-ms:900000}")
    public void backfillOne() {
        if (!backfillRunning.compareAndSet(false, true)) return;
        assets.findTopByStatusAndPreviewStatusInOrderByCreatedAtAsc(MemoryAssetStatus.READY,
                        List.of(PreviewStatus.PENDING, PreviewStatus.FAILED))
                .ifPresentOrElse(asset -> worker.execute(() -> {
                    try { process(asset.getId()); } finally { backfillRunning.set(false); }
                }), () -> backfillRunning.set(false));
    }

    void process(String assetId) {
        MemoryAsset asset = claim(assetId);
        if (asset == null) return;
        Path directory = null;
        try {
            if (asset.getUploadedSizeBytes() != null && asset.getUploadedSizeBytes() > maxSourceBytes) {
                throw new PreviewException("Media is too large for bounded preview processing");
            }
            directory = Files.createTempDirectory("gugum-preview-");
            Path source = directory.resolve("source");
            try (InputStream input = storage.open(asset.getObjectKey())) { Files.copy(input, source); }
            String smallKey = asset.getObjectKey() + ".preview-480.webp";
            String mediumKey = asset.getObjectKey() + ".preview-1280.webp";
            Path small = directory.resolve("small.webp");
            Path medium = directory.resolve("medium.webp");
            generateWebp(source, small, asset.getContentType(), 480);
            generateWebp(source, medium, asset.getContentType(), 1280);
            storeVariant(smallKey, small);
            storeVariant(mediumKey, medium);
            complete(assetId, smallKey, mediumKey);
        } catch (Exception exception) {
            fail(assetId);
        } finally {
            deleteDirectory(directory);
        }
    }

    @Transactional
    protected MemoryAsset claim(String assetId) {
        MemoryAsset asset = assets.findById(assetId).orElse(null);
        if (asset == null || asset.getStatus() != MemoryAssetStatus.READY
                || (asset.getPreviewStatus() != PreviewStatus.PENDING && asset.getPreviewStatus() != PreviewStatus.FAILED)) return null;
        asset.markPreviewProcessing();
        return assets.save(asset);
    }

    @Transactional
    protected void complete(String assetId, String smallKey, String mediumKey) {
        assets.findById(assetId).ifPresent(asset -> {
            asset.setPreviewObjectKeys(smallKey, mediumKey);
            asset.markPreviewReady();
            assets.save(asset);
        });
    }

    @Transactional
    protected void fail(String assetId) {
        assets.findById(assetId).ifPresent(asset -> { asset.markPreviewFailed(); assets.save(asset); });
    }

    private void generateWebp(Path source, Path destination, String contentType, int maximumDimension)
            throws IOException, InterruptedException {
        List<String> command = new java.util.ArrayList<>(List.of("ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin"));
        if (contentType.startsWith("video/")) command.addAll(List.of("-ss", "00:00:01"));
        command.addAll(List.of("-i", source.toString(), "-frames:v", "1", "-vf",
                "scale=w='min(" + maximumDimension + ",iw)':h='min(" + maximumDimension + ",ih)':force_original_aspect_ratio=decrease",
                "-c:v", "libwebp", "-q:v", "75", "-y", destination.toString()));
        Process process = new ProcessBuilder(command).redirectErrorStream(true).start();
        try (InputStream ignored = process.getInputStream()) {
            if (!process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS)) {
                process.destroyForcibly();
                throw new PreviewException("Preview processor timed out");
            }
        }
        if (process.exitValue() != 0 || !Files.isRegularFile(destination) || Files.size(destination) == 0) {
            throw new PreviewException("Preview processor did not create an image");
        }
    }

    private void storeVariant(String key, Path file) throws IOException {
        long size = Files.size(file);
        if (size > 20 * 1024 * 1024) throw new PreviewException("Generated preview exceeds the size limit");
        try (InputStream preview = Files.newInputStream(file)) { storage.put(key, preview, size, WEBP); }
    }

    private void deleteDirectory(Path directory) {
        if (directory == null) return;
        try (var paths = Files.walk(directory)) {
            paths.sorted(java.util.Comparator.reverseOrder()).forEach(path -> {
                try { Files.deleteIfExists(path); } catch (IOException ignored) { }
            });
        } catch (IOException ignored) { }
    }

    static class PreviewException extends RuntimeException { PreviewException(String message) { super(message); } }
}
