import Link from 'next/link';
import type { ReactNode } from 'react';
import { AudioLines, Clapperboard, Film, ImageIcon, Play, Sparkles } from 'lucide-react';
import { BrandLockup } from '@/components/ui/BrandLockup';
import { cn } from '@/lib/utils';

type AuthVariant = 'login' | 'onboarding';
type OnboardingTab = 'register' | 'verify-otp' | 'reset-password';

interface AuthSplitShellProps {
  variant: AuthVariant;
  activeTab?: OnboardingTab;
  showTabs?: boolean;
  children: ReactNode;
}

const ONBOARDING_TABS: Array<{ key: OnboardingTab; label: string; href: string }> = [
  { key: 'register', label: 'Sign Up', href: '/register' },
  { key: 'verify-otp', label: 'Verify Email', href: '/verify-otp' },
  { key: 'reset-password', label: 'Reset Password', href: '/reset-password' },
];

export function AuthSplitShell({
  variant,
  activeTab,
  showTabs = false,
  children,
}: AuthSplitShellProps) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Left Creative Showcase Panel */}
      <aside className="bg-creatiq-showcase hidden flex-col justify-between border-r border-white/10 p-10 lg:flex">
        <div className="flex items-center justify-between">
          <BrandLockup href="/" />
          <span className="text-xs text-slate-400">
            {variant === 'login' ? 'Creator Workspace' : 'Unified Creator Platform'}
          </span>
        </div>

        <div className="mx-auto my-auto w-full max-w-lg py-10">
          {variant === 'login' ? (
            <>
              <h2 className="text-4xl font-bold leading-tight tracking-tight text-white">
                Your Ideas. Your Creative Universe.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                Transform raw concepts into studio-grade videos, Instagram Reels, editorial posts,
                scripts, and ElevenLabs voiceovers in one unified workspace.
              </p>

              <div className="mt-8 grid grid-cols-12 gap-4">
                {/* Featured 9:16 Video Reel preview card */}
                <div className="col-span-7 flex flex-col justify-between rounded-xl border border-white/10 bg-[#141927]/90 p-4 shadow-xl">
                  <div className="relative flex h-40 flex-col justify-between overflow-hidden rounded-lg bg-gradient-to-br from-slate-800 via-[#1b1635] to-[#0f172a] p-3">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur">
                      <Film className="h-3 w-3 text-violet-400" />
                      AI Reel · 9:16
                    </span>

                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-white">
                          Summer Fitness Campaign
                        </p>
                        <p className="text-[11px] text-slate-300">
                          Script + Storyboard + Voiceover
                        </p>
                      </div>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-white shadow-lg">
                        <Play className="h-3.5 w-3.5 fill-white" />
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2 text-[11px] font-mono text-slate-400">
                    <span>00:14</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full w-3/5 rounded-full bg-gradient-to-r from-violet-500 to-purple-400" />
                    </div>
                    <span>00:30</span>
                  </div>
                </div>

                {/* Right column mini studio cards */}
                <div className="col-span-5 flex flex-col gap-4">
                  <div className="flex flex-1 flex-col justify-between rounded-xl border border-white/10 bg-[#141927]/90 p-3.5">
                    <div className="relative flex h-24 items-start justify-end rounded-lg bg-gradient-to-tr from-[#1a1d2d] via-[#2b2247] to-[#111522] p-2">
                      <span className="rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-slate-200">
                        1:1 Post
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between">
                      <div>
                        <p className="text-xs font-semibold text-white">Product Launch Visual</p>
                        <p className="text-[11px] text-slate-400">
                          Instagram visual & caption
                        </p>
                      </div>
                      <Sparkles className="h-4 w-4 shrink-0 text-violet-400" />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#141927]/90 p-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/20 text-violet-300">
                        <AudioLines className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-white">ElevenLabs Voice</p>
                        <p className="text-[10px] text-slate-400">Curated English</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-emerald-400">Ready</span>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-4xl font-bold leading-tight tracking-tight text-white">
                Turn Your Imagination Into Content.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                Everything you need to create, manage, and organize professional AI content,
                isolated per workspace.
              </p>

              <div className="mt-8 space-y-3.5">
                <FeatureRow
                  icon={Clapperboard}
                  title="AI Video Creation"
                  description="Generate video scripts, storyboards, and Reels in 9:16, 1:1, or 16:9 formats."
                />
                <FeatureRow
                  icon={ImageIcon}
                  title="AI Image Generation"
                  description="Produce high-craft Instagram visuals in 1:1 and 4:5 aspect ratios with clean assets."
                />
                <FeatureRow
                  icon={AudioLines}
                  title="Intelligent Voiceovers"
                  description="Synthesize expressive English narration powered by ElevenLabs across projects."
                />
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/10 pt-5 text-xs text-slate-500">
          <span>
            {variant === 'login'
              ? 'Video, Imagery, Scripts & Voiceovers in one studio.'
              : 'Organized by project. Isolated by creator.'}
          </span>
          <span>creatiq.studio</span>
        </div>
      </aside>

      {/* Right Authentication Form Panel */}
      <main className="flex flex-col justify-between bg-[#090B11] px-6 py-8 sm:px-12">
        <div className="flex items-center justify-between lg:hidden">
          <BrandLockup href="/" />
          <Link href="/" className="text-xs text-slate-400 hover:text-white">
            System health
          </Link>
        </div>

        <div className="mx-auto my-auto w-full max-w-md py-8">
          {showTabs && (
            <div className="mb-8 inline-flex rounded-full border border-white/10 bg-[#121622] p-1">
              {ONBOARDING_TABS.map((tab) => {
                const isActive = activeTab === tab.key;
                return (
                  <Link
                    key={tab.key}
                    href={tab.href}
                    className={cn(
                      'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                      isActive
                        ? 'bg-primary text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200',
                    )}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </div>
          )}

          {children}
        </div>

        <div className="hidden items-center justify-end text-xs text-slate-500 lg:flex">
          <Link href="/" className="hover:text-slate-300">
            System Health Status
          </Link>
        </div>
      </main>
    </div>
  );
}

function FeatureRow({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Clapperboard;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-[#141927]/85 p-4">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-violet-500/20 bg-violet-500/15 text-violet-300">
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <p className="text-sm font-semibold text-white">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{description}</p>
      </div>
    </div>
  );
}
