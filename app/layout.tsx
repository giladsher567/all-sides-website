import type { Metadata } from "next";
import { Frank_Ruhl_Libre, Rubik } from "next/font/google";
import "./globals.css";

// סריף עברי קלאסי לכותרות (תחושת עיתון) + סאנס נקי לממשק
const serif = Frank_Ruhl_Libre({
  subsets: ["hebrew"],
  weight: ["500", "700", "900"],
  variable: "--font-serif",
  display: "swap",
});
const sans = Rubik({
  subsets: ["hebrew", "latin"],
  variable: "--font-sans",
  display: "swap",
});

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
      <body className={`${serif.variable} ${sans.variable}`}>{children}</body>
    </html>
  );
}
