"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
  acceptAll,
  getConsent,
  hasDecided,
  rejectAll,
  setConsent,
  subscribe,
} from "@/lib/consent/store";
import type { ConsentState } from "@/lib/consent/types";

import styles from "./ConsentBanner.module.scss";

/** Auth funnel pages where the banner is suppressed — it was overlapping the
 *  submit CTA and tanking signup conversion. */
const SUPPRESSED_PATHS = ["/giris", "/kayit"];

/**
 * KVKK Kurulu'nun 2022 Çerez Rehberi'ne uyum için önceden açık rıza (opt-in)
 * bannerı. Mount edildiğinde çerezden mevcut tercihleri okur; henüz karar
 * verilmediyse görünür olur ve kullanıcı seçimini yapana kadar analytics /
 * pazarlama script'leri **yüklenmez**.
 *
 * "Tümünü Reddet" seçeneği "Tümünü Kabul Et" kadar prominent gösterilir —
 * aksi hâlde onay geçerli sayılmaz (Rehber §4.3). Ayrı tercih için "Ayarla"
 * panelini açar.
 */
export function ConsentBanner() {
  const pathname = usePathname();
  const suppressed = SUPPRESSED_PATHS.includes(pathname ?? "");

  const [state, setState] = useState<ConsentState | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [prefs, setPrefs] = useState({ analytics: false, marketing: false });
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const current = getConsent();
    setState(current);
    setPrefs({ analytics: current.analytics, marketing: current.marketing });
    return subscribe((next) => setState(next));
  }, []);

  // Publish the banner's live height as a CSS variable so the page below can
  // reserve room for it (padding-bottom in globals.css). Without this, fixed
  // banner overlaps the bottom of long forms (/kayit submit button) — users
  // can't reach the submit button without dismissing the banner first.
  const visible =
    !suppressed && Boolean(state) && !hasDecided(state as ConsentState);
  useEffect(() => {
    if (!visible) {
      document.body.style.removeProperty("--consent-banner-h");
      return;
    }
    const el = wrapRef.current;
    if (!el) return;
    const publish = () => {
      document.body.style.setProperty(
        "--consent-banner-h",
        `${el.offsetHeight}px`,
      );
    };
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.body.style.removeProperty("--consent-banner-h");
    };
  }, [visible, expanded]);

  if (suppressed) return null;
  if (!state) return null;
  if (hasDecided(state)) return null;

  function handleAcceptAll() {
    acceptAll();
  }
  function handleRejectAll() {
    rejectAll();
  }
  function handleSave() {
    setConsent(prefs);
  }

  return (
    <div
      ref={wrapRef}
      className={styles.wrap}
      role="dialog"
      aria-live="polite"
      aria-labelledby="consent-heading"
    >
      <div className={styles.inner}>
        <h2 id="consent-heading" className={styles.heading}>
          Çerez tercihlerini seç
        </h2>
        <p className={styles.body}>
          Fondeks, hizmetin çalışması için gereken teknik çerezleri kullanır.
          Analitik ve pazarlama çerezleri yalnızca onayın ile yüklenir.
          Ayrıntılar{" "}
          <Link href="/gizlilik" className={styles.link}>
            Gizlilik Sözleşmesi
          </Link>
          'nde yer alır.
        </p>

        {expanded ? (
          <div className={styles.prefs}>
            <label className={styles.pref}>
              <input type="checkbox" checked disabled aria-readonly />
              <span>
                <span className={styles.prefLabel}>Zorunlu çerezler</span>
                <span className={styles.prefHint}>
                  Oturum ve güvenlik için gereklidir, kapatılamaz.
                </span>
              </span>
            </label>

            <label className={styles.pref}>
              <input
                type="checkbox"
                checked={prefs.analytics}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, analytics: e.target.checked }))
                }
              />
              <span>
                <span className={styles.prefLabel}>Analitik çerezler</span>
                <span className={styles.prefHint}>
                  Google Analytics ve Amplitude — hangi özelliklerin
                  kullanıldığını anlamak için.
                </span>
              </span>
            </label>

            <label className={styles.pref}>
              <input
                type="checkbox"
                checked={prefs.marketing}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, marketing: e.target.checked }))
                }
              />
              <span>
                <span className={styles.prefLabel}>Pazarlama çerezleri</span>
                <span className={styles.prefHint}>
                  Kampanya ve reklam performansını ölçmek için kullanılır.
                </span>
              </span>
            </label>
          </div>
        ) : null}

        <div className={styles.actions}>
          {expanded ? (
            <>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => setExpanded(false)}
              >
                Geri
              </button>
              <button
                type="button"
                className={styles.primary}
                onClick={handleSave}
              >
                Seçimimi kaydet
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => setExpanded(true)}
              >
                Ayarla
              </button>
              <button
                type="button"
                className={styles.secondary}
                onClick={handleRejectAll}
              >
                Tümünü Reddet
              </button>
              <button
                type="button"
                className={styles.primary}
                onClick={handleAcceptAll}
              >
                Tümünü Kabul Et
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
