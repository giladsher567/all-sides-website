import { BiasDistribution } from "@/lib/bias";
import { BiasBucket } from "@/lib/types";

const order: BiasBucket[] = ["left", "center", "right"];
const label: Record<BiasBucket, string> = { left: "שמאל", center: "מרכז", right: "ימין" };

export default function BiasBar({ dist }: { dist: BiasDistribution }) {
  return (
    <div>
      <div className="bias-bar" role="img" aria-label="התפלגות הטיה של המקורות">
        {order.map((bucket) => {
          const pct = dist.percentages[bucket];
          if (pct === 0) return null;
          return (
            <div
              key={bucket}
              className={`bias-seg ${bucket}`}
              style={{ width: `${pct}%` }}
              title={`${label[bucket]} ${pct}%`}
            />
          );
        })}
      </div>
      <div className="bias-legend">
        {order.map((bucket) => {
          const pct = dist.percentages[bucket];
          if (pct === 0) return null;
          return (
            <span key={bucket} className={`leg leg-${bucket}`}>
              <span className="dot" />
              {label[bucket]} {pct}%
            </span>
          );
        })}
      </div>
    </div>
  );
}
