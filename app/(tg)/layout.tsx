import "../globals.css";
import Script from "next/script";
import { Inter } from "next/font/google";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "cyrillic"],
  display: "swap",
});

export const metadata = {
  title: "Viola — керування",
  robots: { index: false, follow: false },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

/** Root layout for the Telegram Mini App: no site header, footer or analytics. */
export default function TelegramLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uk" className={inter.variable} data-theme="light" suppressHydrationWarning>
      <head>
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
      </head>
      {/* Telegram's own background, so nothing light shows around the page in a dark Telegram. */}
      <body className="antialiased" style={{ background: "var(--tg-theme-secondary-bg-color, #F5F3EF)" }}>{children}</body>
    </html>
  );
}
