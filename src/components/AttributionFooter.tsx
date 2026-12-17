export function AttributionFooter() {
  return (
    <footer className="mt-6 pt-4 border-t border-slate-200/70 text-[11px] leading-relaxed text-slate-400 space-y-1">
      <p>
        词条、原创插图与英美音频改编自{' '}
        <a
          href="https://github.com/designfuchen/word-atlas"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-slate-600"
        >
          Word Atlas（词光）
        </a>
        （作者：Word Atlas contributors），依据{' '}
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-slate-600"
        >
          CC BY 4.0
        </a>{' '}
        协议使用；本应用已筛选四六级子集并移除全部中文释义，不代表原作者对本应用背书。
      </p>
      <p>
        四六级词表交集索引源自{' '}
        <a
          href="https://github.com/KyleBing/english-vocabulary"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-slate-600"
        >
          KyleBing/english-vocabulary
        </a>
        （BSD-3-Clause）；词频排名来自{' '}
        <a
          href="https://github.com/skywind3000/ECDICT"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-slate-600"
        >
          ECDICT
        </a>
        （MIT，COCA/BNC 字段）；记忆曲线引擎采用{' '}
        <a
          href="https://github.com/open-spaced-repetition/ts-fsrs"
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-slate-600"
        >
          ts-fsrs
        </a>
        （MIT）。
      </p>
      <p>
        母语者词感卡（核心词感 / 脑中画面 / 灵魂例句 / 词根词族 / 高频搭配 / 近义辨析，200 词）为本项目自编原创内容，全英文零中文。
      </p>
    </footer>
  );
}
