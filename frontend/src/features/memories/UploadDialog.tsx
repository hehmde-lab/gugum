import { useUploadForm, UploadDialogProps } from './useUploadForm';
import { Dialog } from '../../shared/Dialog';
import { MediaPicker } from './MediaPicker';
import { DuplicateReview, RaceNotice } from './duplicates/DuplicateReview';

export function UploadDialog(props: UploadDialogProps) {
  if (props.activeDialog !== 'MEMORY' || !props.selected?.canContribute) return null;
  return (
    <UploadForm
      key={JSON.stringify([props.selected.id, props.session.subject, props.session.email])}
      {...props}
      memoryAlbumChoice={
        props.selected.phone && props.memoryAlbumChoice === 'NEW' ? 0 : props.memoryAlbumChoice
      }
    />
  );
}

function UploadForm(props: UploadDialogProps) {
  const { saving, memoryAlbumChoice, setMemoryAlbumChoice, setError } = props;
  const form = useUploadForm(props);
  const {
    check,
    title,
    setTitle,
    description,
    setDescription,
    newAlbumName,
    setNewAlbumName,
    selection,
    setSelection,
    createMemory,
    cancelUpload,
    completed,
  } = form;

  const locked = saving || completed !== undefined;
  if (check.review)
    return (
      <DuplicateReview
        album={memoryAlbumChoice}
        albums={props.albums}
        name={
          memoryAlbumChoice === 'NEW'
            ? newAlbumName
            : (props.albums.find((a) => a.id === memoryAlbumChoice)?.name ??
              (memoryAlbumChoice === 0 ? 'Спогади без альбому' : 'Альбом недоступний'))
        }
        review={check.review}
        save={createMemory}
        back={check.clear}
      />
    );
  return (
    <Dialog title="Новий спогад" onClose={cancelUpload}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void createMemory();
        }}
        className="form-stack dialog-form"
      >
        <p className="muted">
          Спогад буде додано до колекції «{props.selected?.name}».{' '}
          {props.selected?.phone
            ? 'Оберіть наявний альбом.'
            : 'Оберіть наявний альбом або створіть новий.'}
        </p>
        <label>
          Альбом
          <select
            disabled={locked}
            value={memoryAlbumChoice}
            onChange={(event) => {
              check.clear();
              setMemoryAlbumChoice(
                event.target.value === 'NEW' ? 'NEW' : Number(event.target.value),
              );
            }}
          >
            {!props.selected?.phone && <option value="NEW">Створити новий альбом</option>}
            {props.albums.map((album) => (
              <option key={album.id} value={album.id}>
                {album.name}
              </option>
            ))}
          </select>
        </label>
        {memoryAlbumChoice === 'NEW' && (
          <label>
            Назва нового альбому
            <input
              disabled={locked}
              value={newAlbumName}
              onChange={(event) => {
                check.clear();
                setNewAlbumName(event.target.value);
              }}
              required
              maxLength={255}
              autoFocus
            />
          </label>
        )}
        <label>
          Назва спогаду
          <input
            disabled={locked}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            maxLength={255}
            autoFocus={memoryAlbumChoice !== 'NEW'}
          />
        </label>
        <label>
          Опис (необов’язково)
          <textarea
            disabled={locked}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={4000}
            rows={4}
          />
        </label>
        <MediaPicker
          selection={selection}
          saving={locked}
          setSelection={setSelection}
          clearError={() => {
            check.clear();
            setError(undefined);
          }}
        />
        <UploadStatus form={form} saving={saving} error={props.error} />
      </form>
    </Dialog>
  );
}

function UploadStatus({
  form,
  saving,
  error,
}: {
  form: ReturnType<typeof useUploadForm>;
  saving: boolean;
  error?: string;
}) {
  const {
    selection: { files },
    check,
    title,
    total,
    completed,
    paused,
    skipped,
    cancelCheck,
    cancelUpload,
    pauseUpload,
    createMemory,
    blocked,
  } = form;
  return (
    <>
      {' '}
      {files && completed !== undefined && (
        <p role="status">
          {total === 0
            ? saving
              ? 'Додаємо наявні спогади до альбому…'
              : 'Файли завантажувати не потрібно.'
            : `Завантажено файлів: ${completed} з ${total}.`}
          {paused &&
            (saving
              ? ' Призупиняємо…'
              : ' Призупинено. Залиште це вікно відкритим, щоб продовжити.')}
        </p>
      )}
      {skipped && (
        <p className="form-error" role="alert">
          {skipped.rejected.length > 0 &&
            `Перевірте розмір і формат файлів: ${skipped.rejected.join(', ')}. `}
          {skipped.expired.length > 0 &&
            `Термін завантаження минув. Закрийте вікно й виберіть знову лише ці файли: ${skipped.expired.join(', ')}.`}
        </p>
      )}
      {check.result && <RaceNotice result={check.result} title={title} />}
      {check.progress !== undefined && <p role="status">Перевіряємо файли… {check.progress}%</p>}
      {check.failed && (
        <p role="alert">Перевірка не вдалася. Без неї можна зберегти повторні файли.</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        {check.progress !== undefined ? (
          <button type="button" className="secondary" onClick={cancelCheck}>
            Скасувати перевірку
          </button>
        ) : saving && completed !== undefined ? (
          <button type="button" className="secondary" onClick={pauseUpload} disabled={paused}>
            Призупинити
          </button>
        ) : (
          <button type="button" className="secondary" onClick={cancelUpload} disabled={saving}>
            {completed !== undefined ? 'Закрити' : 'Скасувати'}
          </button>
        )}
        {check.failed && (
          <button type="button" className="secondary" onClick={() => void createMemory('bypass')}>
            Завантажити без перевірки
          </button>
        )}
        {!skipped && !check.result && check.progress === undefined && (
          <button type="submit" disabled={blocked}>
            {check.failed
              ? 'Повторити перевірку'
              : saving
                ? 'Завантажуємо медіа…'
                : completed !== undefined
                  ? 'Продовжити завантаження'
                  : files && files.length > 1
                    ? 'Зберегти спогади'
                    : 'Зберегти спогад'}
          </button>
        )}
      </div>
    </>
  );
}
