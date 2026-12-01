"use client";

import { useEffect, useRef, useState } from "react";
import { Cluster } from "@/lib/types";
import StoryCard from "./StoryCard";
import { SourcePool } from "@/lib/bias";

// חייב להתאים ל-TOPICS ב-lib/gemini.ts
const ALL = "הכל";
const TOPIC_ORDER = ["פוליטיקה", "ביטחון", "פנים", "חוץ", "כלכלה", "משפט", "ספורט", "תרבות ובידור"];

export default function Feed({ clusters, pool }: { clusters: Cluster[]; pool?: SourcePool }) {
  const [active, setActive] = useState(ALL);
  const [stuck, setStuck] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // הסרגל דביק תמיד; ה-sentinel רק מזהה *מתי* הוא נצמד לראש המסך,
  // כדי לחשוף את שם האתר ולהוסיף צל. בלי זה אין דרך ב-CSS בלבד לדעת "stuck".
  useEffect(() => {
    const el = sentinelRef.current;
    // דפדפנים מלפני 2019 בלי IntersectionObserver: בלי הבדיקה הזו הבנאי זורק
    // ReferenceError בתוך useEffect, וזה מפיל את כל הפיד למסך ריק.
    // עם הבדיקה — הסרגל עדיין דביק (CSS טהור), רק שם האתר לא נחשף בגלילה.
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // רק טאבים שיש להם תוכן כרגע (+ "הכל")
  const present = new Set(clusters.map((c) => c.topic).filter(Boolean) as string[]);
  const tabs = [ALL, ...TOPIC_ORDER.filter((t) => present.has(t))];

  const shown = active === ALL ? clusters : clusters.filter((c) => c.topic === active);

  return (
    <>
      <div ref={sentinelRef} className="nav-sentinel" aria-hidden="true" />

      <div className={`topic-bar${stuck ? " stuck" : ""}`}>
        <div className="container topic-bar-inner">
          {/* נחשף רק כשהסרגל נצמד — אז ה-masthead כבר לא נראה */}
          <span className="topic-bar-brand">כל הצדדים</span>

          <nav className="topic-nav" aria-label="ניווט נושאים">
            {tabs.map((t) => (
              <button
                key={t}
                className={`topic-tab${t === active ? " active" : ""}`}
                onClick={() => setActive(t)}
                aria-current={t === active ? "true" : undefined}
              >
                {t}
              </button>
            ))}
          </nav>
        </div>
      </div>

      <div className="container content">
        <main>
          {shown.length === 0 ? (
            // הפרדה בין "הפיד כולו ריק" (טרם רצה שאיבה) ל"אין תוכן בנושא שנבחר"
            <p className="empty">
              {clusters.length === 0
                ? "עדיין אין סיפורים בפיד. השאיבה הראשונה מהמקורות טרם הושלמה."
                : "אין סיפורים בנושא הזה כרגע."}
            </p>
          ) : (
            shown.map((cluster, i) => (
              <StoryCard key={cluster.id} cluster={cluster} lead={i === 0} pool={pool} />
            ))
          )}
        </main>
      </div>
    </>
  );
}
