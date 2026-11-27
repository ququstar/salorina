import type { Metadata } from "next";
import localFont from "next/font/local";
import { connection } from "next/server";
import "katex/dist/katex.min.css";
import "./globals.css";
import { AppShell, SidebarProvider } from "@/components/sidebar";
import { ActivityProvider } from "@/components/activity-dock";
import { ServerEventsProvider } from "@/components/server-events";
import { AppearanceProvider } from "@/components/settings/appearance";
import { FeaturesProvider } from "@/components/features-provider";
import { RightShelfProvider } from "@/components/right-shelf/right-shelf-context";
import { LocaleProvider } from "@/lib/i18n/locale-context";
import UpdateBanner from "@/components/update-banner";
import { PluginsProvider } from "@/components/plugins";
import { readThemeBoot } from "@/src/server";

// Chrome = JetBrains Mono, teaching prose = Source Sans 3. These two used to
// come from next/font/google, which downloads at BUILD time — impossible here
// (fonts.googleapis.com is unreachable) and fragile for anyone rebuilding the
// fork offline. The same woff2 files now ship from the @fontsource packages in
// node_modules, so the build is offline-safe AND the typography is unchanged.
// Titles keep the bundled lh-cmu face (already local).
const ui = localFont({
	src: "../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
	variable: "--font-jetbrains",
	display: "swap",
	weight: "100 800",
});
const prose = localFont({
	src: "../node_modules/@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2",
	variable: "--font-sans3",
	display: "swap",
	weight: "200 900",
});

export const metadata: Metadata = {
	// Salt fork (2026-11-28): the window title carried the upstream project's
	// name into a product that is called something else on the desktop. The
	// page <title> wins over the shell's BrowserWindow title, so this line IS
	// the title the learner sees in the taskbar.
	title: "Salorina",
	description: "A teacher agent with a memory — sessions, quizzes, and a knowledge graph of what you know.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
	// The theme is server-rendered — its class AND its color variables —
	// so no first frame ever shows the wrong theme. connection(): the
	// record and the theme files are per-machine disk state — without it a
	// prerendered route (settings) would bake the BUILD machine's record.
	await connection();
	const { appearance, theme, vars } = readThemeBoot();
	return (
		<html
			lang="zh-CN"
			className={`${theme.mode} ${ui.variable} ${prose.variable}`}
			style={vars as React.CSSProperties}
			suppressHydrationWarning
		>
			<body className="min-h-dvh antialiased">
			{/* The notification channel rides OUTSIDE everything: sidebar, dock,
				 and pages all subscribe as the polls retire (push S3, 2026-10-02). */}
			<LocaleProvider defaultLocale="zh-CN">
			<ServerEventsProvider>
				<PluginsProvider>
					<AppearanceProvider initialAppearance={appearance} initialTheme={theme}>
						<FeaturesProvider>
							<SidebarProvider>
								<RightShelfProvider>
									<ActivityProvider>
										<AppShell>{children}</AppShell>
									</ActivityProvider>
								</RightShelfProvider>
							</SidebarProvider>
						</FeaturesProvider>
					</AppearanceProvider>
				</PluginsProvider>
			</ServerEventsProvider>
			</LocaleProvider>
			{/* Auto-update banner (Wave C): fixed card, Electron-only pushes. */}
			<UpdateBanner />
		</body>
		</html>
	);
}

