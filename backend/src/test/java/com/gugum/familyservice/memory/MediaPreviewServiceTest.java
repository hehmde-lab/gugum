package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;

import com.gugum.familyservice.media.MediaStorage;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

class MediaPreviewServiceTest {

    @Test
    void runsTheConfiguredNumberOfPreviewJobsConcurrently() throws Exception {
        MediaPreviewService service = spy(new MediaPreviewService(mock(MemoryAssetRepository.class),
                mock(MediaStorage.class), 1_000_000L, 60, 2));
        CountDownLatch started = new CountDownLatch(2);
        CountDownLatch release = new CountDownLatch(1);
        doAnswer(invocation -> {
            started.countDown();
            assertThat(release.await(2, TimeUnit.SECONDS)).isTrue();
            return null;
        }).when(service).process(anyString());

        try {
            service.enqueue("first");
            service.enqueue("second");

            assertThat(started.await(2, TimeUnit.SECONDS)).isTrue();
        } finally {
            release.countDown();
            service.stop();
        }
    }
}
