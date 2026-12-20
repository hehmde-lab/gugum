package lab.hehmde.gugum.sync

import android.content.Context
import androidx.room.*

@Entity
data class Folder(
    @PrimaryKey val source: String,
    val account: String,
    val uri: String,
    val wifi: Boolean,
    val assignment: String = "",
    val revision: Long = 0,
    val status: String = "Очікуємо на перше фото",
    val measured: Boolean = false,
)

@Entity(
    primaryKeys = ["source", "identity"],
    indices = [Index("source", "state")],
    foreignKeys =
        [
            ForeignKey(
                entity = Folder::class,
                parentColumns = ["source"],
                childColumns = ["source"],
                onDelete = ForeignKey.CASCADE,
            )
        ],
)
data class Item(
    val source: String,
    val identity: String,
    val uri: String,
    val name: String,
    val mime: String,
    val size: Long,
    val modified: Long,
    val request: String,
    val seen: Long,
    val state: String,
)

@Dao
interface Queue {
    @Query("SELECT * FROM Folder WHERE account = :account")
    fun folders(account: String): List<Folder>

    @Query("SELECT * FROM Folder WHERE source = :source") fun folder(source: String): Folder?

    @Insert fun add(folder: Folder)

    @Update fun update(folder: Folder)

    @Delete fun remove(folder: Folder)

    @Insert(onConflict = OnConflictStrategy.IGNORE) fun observe(item: Item)

    @Query(
        "SELECT * FROM Item WHERE source = :source AND state='pending' AND seen <= :before ORDER BY seen LIMIT 12"
    )
    fun batch(source: String, before: Long): List<Item>

    @Query("SELECT COUNT(*) FROM Item WHERE source=:source AND state='pending'")
    fun count(source: String): Int

    @Query("UPDATE Folder SET measured=1 WHERE source=:source") fun measured(source: String)

    @Query("SELECT COUNT(*) FROM Item WHERE source=:source AND state='rejected'")
    fun rejected(source: String): Int

    @Update fun update(item: Item)

    @Query("UPDATE Folder SET status=:text WHERE source=:source")
    fun status(source: String, text: String)
}

@Database(entities = [Folder::class, Item::class], version = 1)
abstract class PhotoDb : RoomDatabase() {
    abstract fun queue(): Queue

    companion object {
        private var db: PhotoDb? = null

        @Synchronized
        fun open(context: Context): PhotoDb =
            db
                ?: Room.databaseBuilder(
                        context.applicationContext,
                        PhotoDb::class.java,
                        "gugum-photos.db",
                    )
                    .build()
                    .also { db = it }
    }
}
