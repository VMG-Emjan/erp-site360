import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Site360 | Site ve Apartman Yönetimi",
  description: "Site360 demo site, finans, iletişim ve operasyon yönetim paneli.",
  openGraph: {
    title: "Site360 | Site ve Apartman Yönetimi",
    description: "Site, finans, iletişim ve operasyon yönetimi için interaktif sunum ortamı.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
