import { useEffect, useState } from 'react';
import { Album } from '../../../api';
import { Dialog } from '../../../shared/Dialog';
import { formatCardDate, formatSize } from '../../../shared/format';
import { folderPath } from '../droppedMedia';
import { Group } from './checkDuplicates';
import { Choice, canLink, defaultChoice, PendingReview, Plan, plan } from './plan';
import type { CheckResult } from './useDuplicateCheck';
import './duplicates.css';

type Destination = { album: number | 'NEW'; albums: Album[] };
type ReviewProps = Destination & {
  review: PendingReview;
  name: string;
  back: () => void;
  save: (plan: Plan) => void;
};

function Thumbnail({ file, url }: { file: File; url?: string | null }) {
  const [local, setLocal] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if ((url && !failed) || !file.type.startsWith('image/') || !URL.createObjectURL) return;
    const source = URL.createObjectURL(file);
    setLocal(source);
    return () => URL.revokeObjectURL(source);
  }, [file, url, failed]);
  const src = (!failed && url) || local;
  return src ? (
    <img
      className="duplicate-photo"
      alt=""
      loading="lazy"
      src={src}
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="duplicate-photo">{file.type.startsWith('video/') ? 'Відео' : 'Фото'}</span>
  );
}

function ReviewRow({
  group,
  album,
  albums,
  file,
  choice,
  change,
}: Destination & {
  group: Group;
  file: File;
  choice: Choice;
  change: (next: Choice) => void;
}) {
  const { action, match } = choice;
  const names = albums.filter((a) => match?.albumIds.includes(a.id)).map((a) => a.name);
  const here = match && typeof album === 'number' && match.albumIds.includes(album);
  const name = folderPath(file) || file.name;
  const count = group.indexes.length;
  return (
    <div className="duplicate-row">
      <Thumbnail file={file} url={match?.previewUrl} />
      <div className="duplicate-info">
        <strong>{match?.title ?? name}</strong>
        {match && <span>{name}</span>}
        <span>
          {match &&
            formatCardDate(match.capturedAt ?? match.createdAt, match.captureTimeUnzoned) + ' · '}
          {formatSize(file.size)}
          {count > 1 && ' · Вибрано разів: ' + count}
        </span>
        {match && (
          <span>
            {here
              ? 'Уже в цьому альбомі.'
              : names.length
                ? 'Уже є в альбомах: ' + names.join(', ')
                : 'Уже є в колекції.'}
          </span>
        )}
        {group.matches.length > 1 && (
          <label>
            Наявний спогад
            <select
              value={match?.assetId}
              onChange={(e) =>
                change({
                  action: 'skip',
                  match: group.matches.find((m) => m.assetId === e.target.value),
                })
              }
            >
              {group.matches.map((m, i) => (
                <option key={m.assetId} value={m.assetId}>
                  {i + 1}. {m.title} ·{' '}
                  {formatCardDate(m.capturedAt ?? m.createdAt, m.captureTimeUnzoned)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <select
        aria-label={'Дія для ' + name}
        value={action}
        onChange={(e) => {
          const next = e.target.value;
          if (next === 'link' || next === 'copy' || next === 'skip')
            change({ action: next, match });
        }}
      >
        <option value="skip">{match ? 'Пропустити' : 'Зберегти один'}</option>
        {canLink(match, album) && <option value="link">Додати до альбому</option>}
        <option value="copy">{count > 1 ? 'Зберегти всі копії' : 'Зберегти копію'}</option>
      </select>
      {match && match.assetCount > 1 && action === 'link' && (
        <label key={match.assetId} className="duplicate-confirm">
          <input type="checkbox" required /> Додати весь спогад разом з усіма файлами (
          {match.assetCount})
        </label>
      )}
    </div>
  );
}

function focusReview(form: HTMLFormElement | null) {
  form?.focus();
  form?.closest('.dialog')?.scrollTo?.(0, 0);
}

export function DuplicateReview({ review, album, albums, name, back, save }: ReviewProps) {
  const { groups, items } = review;
  const [choices, setChoices] = useState(() => groups.map((g) => defaultChoice(g, album)));
  const result = plan(review, choices);
  const total = items.length - result.uploads;
  const repeats = groups.reduce((n, g) => n + g.indexes.length - (g.matches.length ? 0 : 1), 0);
  const title = repeats ? 'Знайдено повторів: ' + repeats : 'Перевірка файлів';
  return (
    <Dialog className="duplicate-review" title={title} onClose={back}>
      <form
        tabIndex={-1}
        ref={focusReview}
        className="dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          save(result);
        }}
      >
        <div>
          <p>
            Альбом «{name}» · Вибрано файлів: {items.length}
          </p>
          {items.some((item) => item.stale) && (
            <p role="status">Перевірте дії для незбережених файлів ще раз.</p>
          )}
          {review.incomplete && <p role="status">Перевірка охоплює ще не всі попередні файли.</p>}
          {groups.length > 1 && (
            <div className="duplicate-bulk">
              <button
                type="button"
                className="secondary"
                onClick={() => setChoices(groups.map((g) => defaultChoice(g, album)))}
              >
                Скинути вибір
              </button>
              {choices.some((c) => canLink(c.match, album)) && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    setChoices(
                      choices.map((c) => (canLink(c.match, album) ? { ...c, action: 'link' } : c)),
                    )
                  }
                >
                  Додати всі доступні до альбому
                </button>
              )}
              <button
                type="button"
                className="secondary"
                onClick={() => setChoices(choices.map((c) => ({ ...c, action: 'copy' })))}
              >
                Зберегти всі копії
              </button>
            </div>
          )}
        </div>
        {groups.length > 0 && (
          <div>
            {groups.map((g, i) => (
              <ReviewRow
                key={i}
                group={g}
                album={album}
                albums={albums}
                file={items[g.indexes[0]].file}
                choice={choices[i]}
                change={(next) => setChoices(choices.map((c, j) => (i === j ? next : c)))}
              />
            ))}
          </div>
        )}
        <div className="duplicate-summary" role="status">
          <strong>
            Нових спогадів — {result.uploads} · Додати наявних — {result.links} · Пропустити —{' '}
            {result.skips}
          </strong>
          {total > 0 && <p>Менше даних для завантаження — {formatSize(result.savedBytes)}.</p>}
          {!result.uploads && !result.links ? (
            <p>Усі файли вже є в колекції.</p>
          ) : (
            <p>Нова назва й опис стосуються лише нових спогадів.</p>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={back}>
            Назад
          </button>
          <button type="submit">
            {!result.uploads && !result.links ? 'Закрити' : 'Зберегти спогади'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function RaceNotice({ result, title }: { result: CheckResult; title: string }) {
  if (result.failed)
    return (
      <p role="status">Завантаження завершено. Не вдалося перевірити одночасні завантаження.</p>
    );
  return (
    <div role="status">
      <strong>Знайдено повтори після завантаження. Обидва спогади збережено.</strong>
      {result.races.map(({ file, match }) => (
        <div key={match.id + '-' + match.assetId} className="duplicate-row">
          <Thumbnail file={file} url={match.previewUrl} />
          <div className="duplicate-info">
            <strong>Завантажено «{title}»</strong>
            <span>{file.name}</span>
            <span>
              У колекції є «{match.title}» ·{' '}
              {formatCardDate(match.capturedAt ?? match.createdAt, match.captureTimeUnzoned)}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
