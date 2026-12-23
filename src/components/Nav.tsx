import { useEffect, useState } from 'react';
import '../styles/nav.css';

const SECTIONS = [
  { id: 'hero', label: 'Home' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'skills', label: 'Skills & Tools' },
  { id: 'projects', label: 'Projects' },
  { id: 'experience', label: 'Experience' },
  { id: 'contact', label: 'Contact' },
];

export function Nav() {
  const [active, setActive] = useState('hero');
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 40);
      // Find which section is currently in view. Each element is looked up
      // with its own id — filtering missing sections out of a parallel array
      // would shift the indexes and highlight the wrong link.
      const midpoint = window.scrollY + window.innerHeight / 2;
      for (let i = SECTIONS.length - 1; i >= 0; i--) {
        const el = document.getElementById(SECTIONS[i].id);
        if (el && el.offsetTop <= midpoint) {
          setActive(SECTIONS[i].id);
          break;
        }
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <nav className={`nav ${scrolled ? 'nav--scrolled' : ''}`} aria-label="Sections">
      <div className="nav__inner">
        <a href="#hero" className="nav__logo" aria-label="Kenji Sison">
          KS
        </a>
        <ul className="nav__links">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className={`nav__link ${active === s.id ? 'nav__link--active' : ''}`}
                aria-current={active === s.id ? 'location' : undefined}
              >
                {s.label}
              </a>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="nav__cta nav__cta--download"
          onClick={() => window.print()}
          aria-label="Download PDF resume"
        >
          ↓ PDF
        </button>
      </div>
    </nav>
  );
}