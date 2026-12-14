import { Session } from '../../api';

type ServiceCard = {
  id: 'MEMORIES' | 'CALENDAR' | 'CHORES' | 'TRADITIONS';
  title: string;
  description: string;
  eyebrow: string;
};

const serviceCards: ServiceCard[] = [
  {
    id: 'MEMORIES',
    eyebrow: 'Вже доступно',
    title: 'Сімейні спогади',
    description: 'Фото, відео й історії, до яких хочеться повертатися.',
  },
  {
    id: 'CALENDAR',
    eyebrow: 'Незабаром',
    title: 'Родинний календар',
    description: 'Збирайте важливі дні, зустрічі та маленькі плани в одному місці.',
  },
  {
    id: 'CHORES',
    eyebrow: 'Незабаром',
    title: 'Рейтинг поведінки',
    description: 'Відзначайте добрі вчинки та підтримуйте маленькі щоденні перемоги.',
  },
  {
    id: 'TRADITIONS',
    eyebrow: 'Незабаром',
    title: 'Family Status',
    description: 'Діліться настроєм, новинами й тим, чим живе родина сьогодні.',
  },
];

function ServiceIllustration({ service }: { service: ServiceCard['id'] }) {
  const serviceAsset = (filename: string) => `${import.meta.env.BASE_URL}services/${filename}`;
  if (service === 'MEMORIES') return <img src={serviceAsset('memories-icon.png')} alt="" />;
  if (service === 'CALENDAR') return <img src={serviceAsset('family-calendar-icon.png')} alt="" />;
  if (service === 'CHORES') return <img src={serviceAsset('behavior-rating-icon.png')} alt="" />;
  return <img src={serviceAsset('family-status-icon.png')} alt="" />;
}

export function AppHub({
  session,
  onOpenMemories,
  onLogout,
}: {
  session: Session;
  onOpenMemories: () => void;
  onLogout: () => void;
}) {
  return (
    <main className="service-hub">
      <header className="hub-header">
        <a className="hub-brand" href="#top" aria-label="Gugum, головна сторінка">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          <span>gugum</span>
        </a>
        <div className="hub-account">
          <span>{session.email}</span>
          <button type="button" className="hub-logout" onClick={onLogout}>
            Вийти
          </button>
        </div>
      </header>
      <section className="hub-intro" id="top">
        <div>
          <p className="hub-intro-title">Ваш сімейний простір</p>
        </div>
        <div className="hub-sun" aria-hidden="true">
          <span>✦</span>
          <i />
          <b />
        </div>
      </section>
      <section className="services-section" aria-labelledby="services-title">
        <div className="services-heading">
          <h2 id="services-title">Оберіть простір</h2>
          <span className="services-note">1 із 4 сервісів готовий</span>
        </div>
        <div className="services-grid">
          {serviceCards.map((service) => {
            const available = service.id === 'MEMORIES';
            return (
              <article
                className={`service-card service-${service.id.toLowerCase()}${available ? ' is-available' : ''}`}
                key={service.id}
              >
                <div className="service-card-top">
                  <span className="service-status">{service.eyebrow}</span>
                  <div className="service-illustration">
                    <ServiceIllustration service={service.id} />
                  </div>
                </div>
                <div className="service-copy">
                  <h3>{service.title}</h3>
                  <p>{service.description}</p>
                </div>
                {available ? (
                  <button type="button" className="open-service" onClick={onOpenMemories}>
                    Відкрити спогади <span aria-hidden="true">→</span>
                  </button>
                ) : (
                  <span className="service-waiting">Ми вже готуємо цей простір</span>
                )}
              </article>
            );
          })}
        </div>
      </section>
      <footer className="hub-footer">
        <span>Gugum · місце для своїх</span>
        <span>Зроблено з теплом для родини</span>
      </footer>
    </main>
  );
}
