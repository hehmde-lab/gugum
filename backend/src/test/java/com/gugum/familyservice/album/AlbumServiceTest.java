package com.gugum.familyservice.album;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import com.gugum.familyservice.security.UserRole;
import org.junit.jupiter.api.Test;

class AlbumServiceTest {

    @Test
    void requiresAnAlbumWhenCreatingAMemory() {
        AlbumService service = new AlbumService(mock(AlbumRepository.class), mock(CollectionAccessService.class), mock(MediaStorage.class));

        assertThatThrownBy(() -> service.requireInCollection(1L, null,
                new RequestActor("owner@gugum.local", UserRole.OWNER)))
                .isInstanceOf(AlbumService.AlbumRequiredException.class);
    }
}
