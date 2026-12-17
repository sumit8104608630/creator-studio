import Link from 'next/link';
import { Hexagon } from 'lucide-react';

export function BrandLockup({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5 group">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#8B5CF6] to-[#6D28D9] text-white shadow-[0_0_16px_rgba(124,58,237,0.45)]">
        <Hexagon className="h-4 w-4 fill-white/15" />
      </span>
      <span className="text-base font-bold tracking-tight text-white">Creatiq</span>
      <span className="rounded-full border border-violet-500/30 bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-300">
        AI Studio
      </span>
    </Link>
  );
}
