import type { Collection } from '../../api';
import { CollectionIcon } from './icons';
import { ShellIcon, ShellMenu } from './ShellMenu';

export function CollectionSwitch({
  collections,
  selected,
  onSelect,
  onCreate,
}: {
  collections: Collection[];
  selected?: Collection;
  onSelect: (collectionId: number) => void;
  onCreate: () => void;
}) {
  const name = selected?.name ?? 'Колекції';
  return (
    <ShellMenu
      className="collection-menu"
      heading={name}
      label={selected ? `Змінити колекцію · ${name}` : name}
      trigger={
        <>
          {selected?.phone ? <ShellIcon name="lock" /> : <CollectionIcon />}
          <span>{name}</span>
          <ShellIcon name="down" />
        </>
      }
    >
      {collections.map((collection) => (
        <button
          key={collection.id}
          type="button"
          role="menuitemradio"
          aria-checked={collection.id === selected?.id}
          tabIndex={-1}
          onClick={() => onSelect(collection.id)}
        >
          <span>
            {collection.name}
            <small>
              {collection.phone
                ? 'Лише для вас'
                : collection.global
                  ? 'Сімейна'
                  : collection.canManage
                    ? 'Ваша'
                    : 'Надано доступ'}
              {collection.description && ` · ${collection.description}`}
            </small>
          </span>
          {collection.id === selected?.id && <ShellIcon name="check" />}
        </button>
      ))}
      <button type="button" role="menuitem" tabIndex={-1} onClick={onCreate}>
        <ShellIcon name="plus" />
        Створити колекцію
      </button>
    </ShellMenu>
  );
}
