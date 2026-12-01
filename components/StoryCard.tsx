"use client";

import { useState } from "react";
import { Cluster, BiasBucket, biasBucket } from "@/lib/types";
import { computeDistribution, bucketLabel, SourcePool } from "@/lib/bias";
import BiasBar from "./BiasBar";

const groupOrder: BiasBucket[] = ["left", "center", "right"];

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(diffMs / 3600_000);
  if (hours < 1) return "עכשיו";
  if (hours < 24) return `לפני ${hours}ש'`;
  return `לפני ${Math.floor(hours / 24)} ימים`;
}

export default function StoryCard({
  cluster,
  lead = false,
  pool,
}: {
  cluster: Cluster;
  lead?: boolean;
  pool?: SourcePool;
}) {
  const [expanded, setExpanded] = useState(false);
  const dist = computeDistribution(cluster, pool);

  return (
    <article className={`story${lead ? " lead" : ""}`}>
      <div className="kicker">
        {cluster.topic && <span>{cluster.topic}</span>}
        {dist.blindspot && (
          <span className="blindspot">· לא סוקר ב{bucketLabel[dist.blindspot]}</span>
        )}
      </div>

      <h2 className="story-title">{cluster.representativeTitle}</h2>

      <div className="story-meta">
        {cluster.sourceCount} מקורות · {timeAgo(cluster.lastUpdatedAt)}
      </div>

      <BiasBar dist={dist} />

      <button className="expand-btn" onClick={() => setExpanded((v) => !v)}>
        {expanded ? "▲ סגור" : "▾ מה כל צד מספר"}
      </button>

      {expanded && (
        <div className="groups">
          {groupOrder.map((bucket) => {
            const rows = cluster.articles.filter(
              (a) => biasBucket(a.source.biasSecurity) === bucket
            );
            if (rows.length === 0) return null;
            return (
              <div className="group" key={bucket}>
                <div className={`group-header ${bucket}`}>
                  <span className="dot" />
                  {bucketLabel[bucket]}
                </div>
                {rows.map((a) => (
                  <div className="source-row" key={a.id}>
                    <span className="source-name">{a.source.name}</span>
                    <a
                      className="source-headline"
                      href={a.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {a.title}
                      <span className="ext">↗</span>
                    </a>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}
