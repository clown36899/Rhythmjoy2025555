import { Link } from 'react-router-dom';
import { SITE_MENU_SECTIONS } from '../../config/menuConfig';
import { useAuth } from '../../contexts/AuthContext';
import { isTempoToolItemHidden, useTempoToolVisibilitySettings } from '../../hooks/useTempoToolVisibilitySettings';
import './SiteMapPage.css';

export default function SiteMapPage() {
    const { user, isAdmin, isAuthCheckComplete } = useAuth();
    const { settings, isLoading } = useTempoToolVisibilitySettings();

    return (
        <nav className="sitemap-container" aria-labelledby="sitemap-title">
            <h1 id="sitemap-title">사이트맵</h1>
            {SITE_MENU_SECTIONS.map(section => {
                // The service paths in SITE_MENU_SECTIONS use the same slugs as the route gates.
                const items = section.items.filter(item => isAdmin || item.type === 'personal' || item.type === 'home'
                    || (!isLoading && !isTempoToolItemHidden(settings, item.path.slice(1))));
                const shortcuts = user ? items.flatMap(item => item.children || []) : [];

                return (
                    <section className="sitemap-section" key={section.title}>
                        <h2>{section.title}</h2>
                        <div className="sitemap-grid">
                            {items.map(item => {
                                const requiresLogin = item.path === '/my-activities' && !user;
                                const content = (
                                    <>
                                        <span className="sitemap-icon-box" aria-hidden="true">
                                            <i className={item.icon} />
                                        </span>
                                        <span className="sitemap-label">
                                            <strong>{item.title}</strong>
                                            <span>{requiresLogin ? '로그인 후 확인' : item.desc}</span>
                                        </span>
                                    </>
                                );
                                return requiresLogin ? (
                                    <button
                                        key={item.path}
                                        type="button"
                                        className="sitemap-card"
                                        disabled={!isAuthCheckComplete}
                                        onClick={() => window.dispatchEvent(new CustomEvent('openLoginModal', {
                                            detail: { message: '내 활동은 로그인 후 확인할 수 있습니다.' },
                                        }))}
                                    >
                                        {content}
                                    </button>
                                ) : (
                                    <Link key={item.path} className="sitemap-card" to={item.path} draggable={false}>
                                        {content}
                                    </Link>
                                );
                            })}
                        </div>
                        {shortcuts.length > 0 && (
                            <div className="sitemap-shortcuts">
                                {shortcuts.map(child => (
                                    <Link key={child.path} to={child.path} draggable={false}>
                                        <i className={child.icon} aria-hidden="true" />{child.title}
                                    </Link>
                                ))}
                            </div>
                        )}
                    </section>
                );
            })}
        </nav>
    );
}
