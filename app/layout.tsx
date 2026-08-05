import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "כל הצדדים | חדשות ישראל מכל נקודות המבט",
  description:
    "אגרגטור חדשות ישראלי שמראה איך כל צד של המפה הפוליטית מסקר את אותו אירוע.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="he" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
