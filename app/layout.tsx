import "@fontsource-variable/inter";
import "./style.css";
export const metadata = { title: "SysEngine · Hospital CRM" };
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
