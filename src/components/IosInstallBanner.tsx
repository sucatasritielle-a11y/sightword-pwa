import { useState } from 'react';
import { Smartphone, X } from 'lucide-react';

export function IosInstallBanner() {
  const [dismissed, setDismissed] = useState(false);

  if (typeof window === 'undefined' || dismissed) return null;
  const ua = window.navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  if (!isIos || isStandalone) return null;

  return (
    <div className="mx-4 mt-2 rounded-2xl bg-amber-50 border border-amber-200/80 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900">
      <Smartphone className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
      <div className="flex-1 leading-relaxed">
        <strong>防丢提醒：</strong>iOS Safari 普通标签页超过 7 天未打开可能清理本地进度。请点击底部
        「分享 → 添加到主屏幕」以独立 App 运行，并开启 Gist 同步或定期导出备份。
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="p-1 text-amber-600"
        aria-label="关闭提醒"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
