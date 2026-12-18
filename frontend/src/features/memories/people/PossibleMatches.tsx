import { useCallback, useRef, useState } from 'react';
import { Face, PeopleApi } from './peopleApi';
import { People, useResource } from './usePeople';
import { LoadState, Portrait } from './PeopleDialog';
import { ReviewDialog } from './ReviewDialog';
import { MatchLevel } from './MatchChoices';

type Props = { people: People; api: PeopleApi; personId: string };

export function PossibleMatches({ people, api, personId }: Props) {
  const [page, setPage] = useState(0);
  const [review, setReview] = useState<Face>();
  const heading = useRef<HTMLHeadingElement>(null);
  const { albumId, handleFailure } = people;
  const read = useCallback(
    (signal: AbortSignal) => api.reviews(signal, page, personId, albumId),
    [api, page, personId, albumId],
  );
  const { data, ...loading } = useResource(read, handleFailure, people.refreshVersion);

  function changePage(next: number) {
    setPage(next);
    heading.current?.focus();
  }
  function refresh() {
    setReview(undefined);
    if (page && data?.items.length === 1) changePage(page - 1);
    people.refresh();
    requestAnimationFrame(() => heading.current?.focus());
  }
  return (
    <section aria-label="Можливі збіги" className="possible-matches">
      <h3 ref={heading} tabIndex={-1}>
        Можливі збіги {data && <span>· {data.total}</span>}
      </h3>
      {!data ? (
        <LoadState {...loading} />
      ) : (
        <>
          {data.items.length > 0 ? (
            <>
              <p className="people-count">Лише для вас. Виберіть фото, щоб перевірити збіг.</p>
              <div className="match-strip">
                {data.items.map((face, index) => {
                  const match = face.candidates.find((item) => item.person.id === personId);
                  if (!match) return null;
                  return (
                    <button key={face.id} className="person-choice" onClick={() => setReview(face)}>
                      <Portrait photo={face} />
                      <MatchLevel level={match.level} />
                      <span>Перевірити · № {index + 1}</span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="people-count" role="status">
              На цій сторінці немає збігів для перевірки.
            </p>
          )}
          {(page > 0 || data.hasMore) && (
            <div className="people-controls">
              <button className="secondary" disabled={!page} onClick={() => changePage(page - 1)}>
                Назад
              </button>
              <span>Сторінка {page + 1}</span>
              <button
                className="secondary"
                disabled={!data.hasMore}
                onClick={() => changePage(page + 1)}
              >
                Далі
              </button>
            </div>
          )}
        </>
      )}
      {review && (
        <ReviewDialog
          api={api}
          people={people}
          tag={review}
          galleryPersonId={personId}
          close={() => setReview(undefined)}
          done={refresh}
        />
      )}
    </section>
  );
}
