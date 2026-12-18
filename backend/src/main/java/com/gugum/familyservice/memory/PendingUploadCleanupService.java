package com.gugum.familyservice.memory;

import java.time.Duration;
import java.time.Instant;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/** Removes only new managed pending metadata, never legacy data or storage objects. */
@Service
public class PendingUploadCleanupService {
    private static final org.slf4j.Logger LOGGER =
            org.slf4j.LoggerFactory.getLogger(PendingUploadCleanupService.class);
    private static final int BATCH_SIZE = 100;
    private static final Duration RETENTION = Duration.ofHours(24);
    private final MemoryAssetRepository assets;
    private final MemoryService memories;

    public PendingUploadCleanupService(MemoryAssetRepository assets, MemoryService memories) {
        this.assets = assets;
        this.memories = memories;
    }

    @Scheduled(fixedDelayString = "${app.media.pending-cleanup-interval-ms:3600000}")
    public void cleanup() {
        Instant cutoff = Instant.now().minus(RETENTION);
        cleanupBatch(MemoryAsset.MANAGED_PENDING_SUFFIX, cutoff);
        cleanupBatch(MemoryAsset.INITIAL_PENDING_SUFFIX, cutoff);
    }

    private void cleanupBatch(String suffix, Instant cutoff) {
        var batch =
                assets.findByStatusAndObjectKeyEndingWithAndCreatedAtBeforeOrderByCreatedAtAsc(
                        MemoryAssetStatus.PENDING_UPLOAD,
                        suffix,
                        cutoff,
                        PageRequest.of(0, BATCH_SIZE));
        for (MemoryAsset asset : batch) {
            try {
                memories.expirePendingUpload(asset.getId(), asset.getMemoryId(), cutoff);
            } catch (RuntimeException exception) {
                LOGGER.warn("Unable to expire pending upload {}", asset.getId(), exception);
            }
        }
    }
}
