import { useCallback, useState } from 'react';
import { Candidate, PeopleApi } from './peopleApi';
import { People, useResource, useSave } from './usePeople';
import { ConfirmAction, LoadState, PeopleDialog } from './PeopleDialog';

const states = {
  AVAILABLE: 'Вибрати',
  EXCLUDED: 'Включити знову',
  QUEUED: 'У черзі',
  DONE: 'Перевірити знову',
  FAILED: 'Повторити',
};
export function ScanPicker({
  api,
  people,
  collectionName,
  close,
  done,
}: {
  api: PeopleApi;
  people: People;
  collectionName: string;
  close: () => void;
  done: (message: string) => void;
}) {
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Candidate[]>([]);
  const [consent, setConsent] = useState(false);
  const [rescan, confirmRescan] = useState(false);
  const [exclude, setExclude] = useState<Candidate>();
  const read = useCallback((signal: AbortSignal) => api.candidates(signal, page), [api, page]);
  const { data, ...loading } = useResource(read, people.handleFailure);
  const { save, saving, failure } = useSave(people.handleFailure);
  const generation = people.data?.generation;
  const changed = data && data.generation !== generation;
  function toggle(photo: Candidate) {
    setConsent(false);
    setSelected((items) =>
      items.some((x) => x.assetId === photo.assetId)
        ? items.filter((x) => x.assetId !== photo.assetId)
        : [...items, photo],
    );
  }
  const enabled = people.data?.enabled;
  const repeated = selected.filter((item) => item.status === 'DONE');
  function submit() {
    if (!data || changed || !consent || saving || !selected.length) return;
    if (repeated.length && !rescan) {
      confirmRescan(true);
      return;
    }
    void save(
      () => api.queue(data.generation, !enabled, selected),
      () => done('У черзі на перевірку · ' + selected.length + ' фото'),
    );
  }
  return (
    <PeopleDialog
      title={rescan ? 'Повторити перевірку?' : exclude ? 'Не аналізувати це фото?' : 'Вибрати фото'}
      close={close}
      saving={saving}
    >
      {rescan ? (
        <>
          <div className="scan-picker">
            {repeated.map((photo) => (
              <img key={photo.assetId} alt="Фото для повторної перевірки" src={photo.previewUrl} />
            ))}
          </div>
          <ConfirmAction
            title="Видалити позначки й повторити перевірку"
            saving={saving}
            description={
              'Усі імена, позначки людей і тварин та дані про зовнішність і обличчя на цих фото буде видалено одразу. Відновити позначки не можна. Фото залишаться. У черзі буде ' +
              selected.length +
              ' фото.'
            }
            action={submit}
            cancel={() => confirmRescan(false)}
          />
        </>
      ) : exclude ? (
        <>
          <img className="exclude-photo" alt="Вибране фото" src={exclude.previewUrl} />
          <ConfirmAction
            title="Не аналізувати це фото"
            description="Усі позначки людей і тварин та дані про зовнішність і обличчя на цьому фото буде видалено. Саме фото залишиться."
            action={() =>
              void save(
                () => api.exclude(exclude.assetId),
                () => done('Фото виключено з перевірки.'),
              )
            }
            saving={saving}
            cancel={() => setExclude(undefined)}
          />
        </>
      ) : (
        <>
          <p>
            <strong>{collectionName}</strong> · Перевірка на домашньому сервері щодня о 03:00 UTC.
            Адміністратор може запустити перевірку раніше.
          </p>
          <p>
            Gugum шукатиме людей і тварин та порівнюватиме їхню зовнішність і обличчя людей із
            підтвердженими фото. Автоматичні категорії можуть бути неточними. Їх та підтверджені
            імена побачать усі, хто має доступ до колекції.
          </p>
          {!data ? (
            <LoadState {...loading} />
          ) : changed ? (
            <p role="alert">Налаштування змінилися. Закрийте вікно й оновіть колекцію.</p>
          ) : (
            <>
              {!data.items.length && <p>Немає доступних фото.</p>}
              <PhotoChoices
                items={data.items}
                selected={selected}
                saving={saving}
                toggle={toggle}
                exclude={setExclude}
              />
              <ScanPages page={page} hasMore={data.hasMore} saving={saving} setPage={setPage} />
              <ScanConsent
                selected={selected}
                saving={saving}
                consent={consent}
                setConsent={setConsent}
              />
              <div className="dialog-actions">
                <button className="secondary" disabled={saving} onClick={close}>
                  Скасувати
                </button>
                <button disabled={saving || !selected.length || !consent} onClick={submit}>
                  {repeated.length
                    ? 'Переглянути зміни'
                    : enabled
                      ? 'Додати до черги'
                      : 'Увімкнути й додати до черги'}{' '}
                  · {selected.length}
                  /100
                </button>
              </div>
            </>
          )}
        </>
      )}
      {failure && (
        <p className="form-error" role="alert">
          {failure}
        </p>
      )}
    </PeopleDialog>
  );
}
function PhotoChoices({
  items,
  selected,
  saving,
  toggle,
  exclude,
}: {
  items: Candidate[];
  selected: Candidate[];
  saving: boolean;
  toggle: (photo: Candidate) => void;
  exclude: (photo: Candidate) => void;
}) {
  return (
    <div className="scan-picker">
      {items.map((photo, index) => {
        const checked = selected.some((x) => x.assetId === photo.assetId);
        const locked = photo.status === 'QUEUED';
        return (
          <div key={photo.assetId}>
            <button
              aria-pressed={checked}
              disabled={saving || locked || (!checked && selected.length >= 100)}
              className="secondary"
              onClick={() => toggle(photo)}
            >
              <img alt={'Фото ' + (index + 1)} src={photo.previewUrl} />
              {checked ? '✓ Вибрано' : states[photo.status]}
            </button>
            {(locked || photo.status === 'FAILED' || photo.status === 'DONE') && (
              <button
                className="danger-link"
                disabled={saving || selected.length > 0}
                onClick={() => exclude(photo)}
                aria-label={'Виключити фото ' + (index + 1)}
              >
                Виключити
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
function ScanPages({
  page,
  setPage,
  hasMore,
  saving,
}: {
  page: number;
  setPage: (page: number) => void;
  hasMore: boolean;
  saving: boolean;
}) {
  if (page === 0 && !hasMore) return null;
  return (
    <div className="people-controls">
      <button className="secondary" disabled={!page || saving} onClick={() => setPage(page - 1)}>
        Назад
      </button>
      <span>Сторінка {page + 1}</span>
      <button className="secondary" disabled={!hasMore || saving} onClick={() => setPage(page + 1)}>
        Далі
      </button>
    </div>
  );
}
function ScanConsent({
  selected,
  saving,
  consent,
  setConsent,
}: {
  selected: Candidate[];
  saving: boolean;
  consent: boolean;
  setConsent: (consent: boolean) => void;
}) {
  return (
    <>
      {selected.some((x) => x.status === 'EXCLUDED') && (
        <p>До перевірки знову буде включено раніше виключені фото.</p>
      )}
      <p>
        Позначки без імен і рамки навколо людей і тварин зберігаються, доки ви їх не видалите. Через
        30 днів під час нічної перевірки Gugum видалить дані про риси обличчя та зовнішність для
        позначок без підтвердженого імені.
      </p>
      <label className="scan-consent">
        <input
          type="checkbox"
          checked={consent}
          disabled={saving || !selected.length}
          onChange={(event) => setConsent(event.target.checked)}
        />
        Дозволяю розпізнавати людей і тварин за зовнішністю та порівнювати обличчя на вибраних фото.
        Зображені люди або їхні опікуни дали згоду.
      </label>
    </>
  );
}
