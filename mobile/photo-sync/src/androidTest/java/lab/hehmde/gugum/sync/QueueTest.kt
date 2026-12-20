package lab.hehmde.gugum.sync

import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class QueueTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun baselineRestartAndDisconnect() {
        val name = "test-queue.db"
        context.deleteDatabase(name)
        fun open() = Room.databaseBuilder(context, PhotoDb::class.java, name).build()
        val local = Folder("a", "one", "content://test/Camera", true)
        val existing =
            Item(
                "a",
                "photo",
                "content://test/1",
                "photo.jpg",
                "image/jpeg",
                30,
                20,
                "request",
                100,
                "baseline",
            )
        fun reopen(test: (PhotoDb) -> Unit) {
            val database = open()
            try {
                test(database)
            } finally {
                database.close()
            }
        }
        reopen {
            val queue = it.queue()
            queue.add(local)
            queue.add(local.copy(account = "two", source = "b"))
            queue.observe(existing)
            queue.observe(existing.copy(state = "pending"))
            assertEquals(0, queue.count("a"))
            queue.observe(
                existing.copy(identity = "copied", state = "pending", request = "original")
            )
            queue.observe(existing.copy(identity = "copied", state = "pending", request = "retry"))
            assertTrue(queue.batch("a", 99).isEmpty())
        }
        reopen {
            val queue = it.queue()
            assertEquals(1, queue.folders("one").size)
            assertEquals("original", queue.batch("a", 100).single().request)
            assertTrue(queue.batch("b", 100).isEmpty())
            queue.remove(local)
            assertEquals(0, queue.count("a"))
            assertEquals(1, queue.folders("two").size)
        }
        context.deleteDatabase(name)
    }
}
