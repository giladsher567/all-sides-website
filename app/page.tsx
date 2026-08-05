import StoryCard from "@/components/StoryCard";
import { mockClusters } from "@/lib/mockData";

// כרגע מציג נתוני דמה. יוחלף בקריאה ל-Supabase ברגע שה-ingestion עובד.
export default function Home() {
  const clusters = mockClusters;

  return (
    <div className="container">
      <header className="site-header">
        <h1>כל הצדדים</h1>
        <p>אותו אירוע, מכל נקודות המבט — שמאל, מרכז וימין זה לצד זה.</p>
      </header>

      <main>
        {clusters.map((cluster) => (
          <StoryCard key={cluster.id} cluster={cluster} />
        ))}
      </main>
    </div>
  );
}
