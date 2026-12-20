package lab.hehmde.gugum

import org.junit.Assert.*
import org.junit.Test

class WebApiTest {
    @Test
    fun webRequestsExcludeNativeSyncAndIdentityDownloads() {
        assertTrue(Gugum.allowedOperation("/collections/5/albums?page=1", "GET", false))
        assertTrue(Gugum.allowedOperation("/auth/me", "GET", false))
        assertFalse(Gugum.allowedOperation("/auth/me", "GET", true))
        assertFalse(Gugum.allowedOperation("/auth/me", "POST", false))
        assertFalse(Gugum.allowedOperation("/me/sync", "GET", false))
        assertFalse(Gugum.allowedOperation("/auth/login", "POST", false))
    }

    @Test
    fun uploadsAreBoundToTheSignedInAccount() {
        assertEquals(mapOf("X-Gugum-Upload-Subject" to "a"), Gugum.uploadHeaders("a", "a"))
        assertThrows(IllegalArgumentException::class.java) { Gugum.uploadHeaders("a", "b") }
    }
}
