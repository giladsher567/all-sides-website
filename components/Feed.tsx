"use client";

import { useState } from "react";
import { Cluster } from "@/lib/types";
import StoryCard from "./StoryCard";

// חייב להתאים ל-TOPICS ב-lib/gemini.ts
const ALL = "הכל";
const TOPIC_ORDER = ["פוליטיקה", "ביטחון", "פנים", "חוץ", "כלכלה", "משפט", "ספורט", "תרבות ובידור"];

export default function Feed({ clusters }: { clusters: Cluster[] }) {
  const [active, setActive] = useState(ALL);

  // רק טאבים שיש להם תוכן כרגע (+ "הכל")
  const present = new Set(clusters.map((c) => c.topic).filter(Boolean) as string[]);
  const tabs = [ALL, ...TOPIC_ORDER.filter((t) => present.has(t))];

  const shown = active === ALL ? clusters : clusters.filter((c) => c.topic === active);

  return (
    <>
      <nav className="topic-nav" aria-label="ניווט נושאים">
        {tabs.map((t) => (
          <button
            key={t}
            className={`topic-tab${t === active ? " active" : ""}`}
            onClick={() => setActive(t)}
          >
            {t}
          </button>
        ))}
      </nav>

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
            <StoryCard key={cluster.id} cluster={cluster} lead={i === 0} />
          ))
        )}
      </main>
    </>
  );
}
