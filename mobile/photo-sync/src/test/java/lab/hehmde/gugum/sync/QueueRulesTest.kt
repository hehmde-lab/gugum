package lab.hehmde.gugum.sync

import org.junit.Assert.*
import org.junit.Test

class QueueRulesTest {
    @Test
    fun overlapRespectsDirectoryBoundaries() {
        assertTrue(overlaps("primary:DCIM", "primary:dcim/Camera"))
        assertTrue(overlaps("primary:", "primary:DCIM"))
        assertFalse(overlaps("primary:DCIM", "primary:DCIM-other"))
        assertFalse(overlaps("sd:DCIM", "primary:DCIM"))
    }

    @Test
    fun identityIncludesChangesAndRetriesAreRevisionSpecific() {
        assertNotEquals(photoIdentity("1", 1, 2), photoIdentity("1", 1, 3))
        assertNotEquals(photoIdentity("1", 1, 2), photoIdentity("1", 4, 2))
        assertNotEquals(photoIdentity("1", 1, 2), photoIdentity("2", 1, 2))
        assertEquals(attemptId("a", 1), attemptId("a", 1))
        assertNotEquals(attemptId("a", 1), attemptId("a", 2))
    }
}
