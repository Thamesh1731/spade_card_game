import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Spade — Multiplayer Team Card Game",
  description: "Real-time multiplayer team-based trick-taking card game",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-emerald-950 text-white antialiased">
        {children}
      </body>
    </html>
  );
}
