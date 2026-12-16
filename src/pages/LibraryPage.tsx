import { useCallback, useEffect, useState } from 'react';
import {
  Flag,
  Image as ImageIcon,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { db, getBookWordIds, getMergedWords, safeDbWrite } from '../db/database';
import { playWordAudio } from '../engine/audio';
import { fetchFreeDictionary } from '../engine/dictionaryApi';
import { compressImageToWebP } from '../engine/media';
import { normalizeWordId } from '../engine/studyDate';
import { MAX_CUSTOM_IMAGES } from '../sync/githubSync';
import type { ActiveBook, AppSettings, MergedWord, WordOverride } from '../types';
import { WordImage } from '../components/WordImage';

interface Props {
  settings: AppSettings;
}

type FilterTab = ActiveBook | 'FLAGGED';

export function LibraryPage({ settings }: Props) {
  const [tab, setTab] = useState<FilterTab>('CET4');
  const [query, setQuery] = useState('');
  const [words, setWords] = useState<MergedWord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [customImgCount, setCustomImgCount] = useState(0);

  // Editor modal state
  const [editing, setEditing] = useState<boolean>(false);
  const [formWord, setFormWord] = useState('');
  const [formUs, setFormUs] = useState('');
  const [formUk, setFormUk] = useState('');
  const [formPos, setFormPos] = useState('n.');
  const [formDef, setFormDef] = useState('');
  const [formEx, setFormEx] = useState('');
  const [formImageUrl, setFormImageUrl] = useState('');
  const [formCustomImgData, setFormCustomImgData] = useState('');
  const [formAudioUs, setFormAudioUs] = useState('');
  const [formAudioUk, setFormAudioUk] = useState('');
  const [isNewCustom, setIsNewCustom] = useState(true);
  const [dictLoading, setDictLoading] = useState(false);
  const [editorMsg, setEditorMsg] = useState('');

  const loadList = useCallback(async () => {
    const allOverrides = await db.wordOverrides.toArray();
    setCustomImgCount(
      allOverrides.filter((o) => !o.deleted && Boolean(o.customImageDataUrl)).length
    );

    let ids: string[];
    if (tab === 'FLAGGED') {
      ids = allOverrides
        .filter((o) => !o.deleted && o.needsBetterImage)
        .map((o) => o.wordId);
    } else {
      ids = await getBookWordIds(tab);
    }

    const q = query.trim().toLowerCase();
    const filteredIds = q ? ids.filter((id) => id.includes(q)) : ids;
    setTotalCount(filteredIds.length);
    const pageIds = filteredIds.slice(0, 60);
    const merged = await getMergedWords(pageIds);
    setWords(merged);
  }, [tab, query]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const openNewModal = () => {
    setIsNewCustom(true);
    setFormWord('');
    setFormUs('');
    setFormUk('');
    setFormPos('n.');
    setFormDef('');
    setFormEx('');
    setFormImageUrl('');
    setFormCustomImgData('');
    setFormAudioUs('');
    setFormAudioUk('');
    setEditorMsg('');
    setEditing(true);
  };

  const openEditModal = (w: MergedWord) => {
    setIsNewCustom(w.source === 'custom');
    setFormWord(w.word);
    setFormUs(w.us);
    setFormUk(w.uk);
    setFormPos(w.senses[0]?.pos || 'n.');
    setFormDef(w.senses[0]?.en || '');
    setFormEx(w.examples[0] || '');
    setFormImageUrl(w.imageUrl || '');
    setFormCustomImgData(w.customImageDataUrl || '');
    setFormAudioUs(w.audioUsUrl || '');
    setFormAudioUk(w.audioUkUrl || '');
    setEditorMsg('');
    setEditing(true);
  };

  const handleAutoFill = async () => {
    setDictLoading(true);
    setEditorMsg('');
    try {
      const data = await fetchFreeDictionary(formWord);
      setFormWord(data.word);
      setFormUs(data.us);
      setFormUk(data.uk);
      if (data.senses[0]) {
        setFormPos(data.senses[0].pos || 'n.');
        setFormDef(data.senses[0].en);
      }
      if (data.examples[0]) setFormEx(data.examples[0]);
      if (data.audioUsUrl) setFormAudioUs(data.audioUsUrl);
      if (data.audioUkUrl) setFormAudioUk(data.audioUkUrl);
      setEditorMsg('已从 Free Dictionary 自动补全音标、英英释义与读音（0 中文）。');
    } catch (err) {
      setEditorMsg(err instanceof Error ? err.message : '自动补全失败');
    } finally {
      setDictLoading(false);
    }
  };

  const handleUploadImage = async (file: File | undefined) => {
    if (!file) return;
    setEditorMsg('');
    try {
      const webpDataUrl = await compressImageToWebP(file, 40 * 1024);
      setFormCustomImgData(webpDataUrl);
      setFormImageUrl('');
      const kb = Math.round((webpDataUrl.length * 3) / 4 / 1024);
      setEditorMsg(`已自动压缩为轻量 WebP（约 ${kb} KB），同步时不占主 JSON 体积。`);
    } catch (err) {
      setEditorMsg(err instanceof Error ? err.message : '图片压缩失败');
    }
  };

  const handleSave = async () => {
    const id = normalizeWordId(formWord);
    if (!id) {
      setEditorMsg('请填写英文单词');
      return;
    }
    if (/[\u4e00-\u9fff]/.test(formDef) || /[\u4e00-\u9fff]/.test(formEx)) {
      setEditorMsg('严格无中文红线：释义与例句请只填写英文！');
      return;
    }

    const existing = await db.wordOverrides.get(id);
    const override: WordOverride = {
      ...(existing || { wordId: id }),
      wordId: id,
      word: formWord.trim(),
      books: isNewCustom ? ['CUSTOM'] : existing?.books,
      us: formUs.trim(),
      uk: formUk.trim(),
      senses: formDef.trim() ? [{ pos: formPos.trim(), en: formDef.trim() }] : existing?.senses,
      examples: formEx.trim() ? [formEx.trim()] : existing?.examples,
      imageUrl: formImageUrl.trim() || undefined,
      customImageDataUrl: formCustomImgData || undefined,
      audioUsUrl: formAudioUs.trim() || undefined,
      audioUkUrl: formAudioUk.trim() || undefined,
      needsBetterImage: false,
      deleted: false,
      isCustom: isNewCustom ? true : existing?.isCustom,
      updatedAt: Date.now(),
    };

    await safeDbWrite(() => db.wordOverrides.put(override));
    setEditing(false);
    loadList();
  };

  const handleSoftDelete = async (wordId: string) => {
    const existing = await db.wordOverrides.get(wordId);
    await safeDbWrite(() =>
      db.wordOverrides.put({
        ...(existing || { wordId }),
        wordId,
        deleted: true,
        customImageDataUrl: undefined,
        updatedAt: Date.now(),
      })
    );
    loadList();
  };

  return (
    <div className="max-w-3xl mx-auto px-4 pt-5 pb-24 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">词库管理</h1>
          <p className="text-xs text-slate-500">
            电脑端加词/换图后，到「设置与同步」一键推给手机（本地图配额 {customImgCount}/
            {MAX_CUSTOM_IMAGES}）
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold shrink-0 active:scale-95"
        >
          <Plus className="w-4 h-4" />
          <span>录入生词</span>
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ['CET4', 'CET-4'],
            ['CET6', 'CET-6'],
            ['ALL', '全集'],
            ['CUSTOM', '自录生词'],
            ['FLAGGED', '待换图'],
          ] as [FilterTab, string][]
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setTab(val)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 ${
              tab === val
                ? 'bg-emerald-600 text-white'
                : 'bg-white text-slate-600 border border-slate-200/80'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索英文单词（显示前 60 条匹配）..."
          className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border border-slate-200/80 text-sm focus:outline-none focus:border-emerald-500"
        />
        <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
          共 {totalCount} 词
        </span>
      </div>

      {/* Word Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {words.map((w) => (
          <div
            key={w.id}
            className="rounded-2xl bg-white border border-slate-200/70 p-3 flex gap-3 items-center"
          >
            <WordImage
              word={w}
              mediaBaseUrl={settings.mediaBaseUrl}
              className="w-20 h-16 shrink-0 rounded-xl"
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-900 truncate">{w.word}</span>
                {w.needsBetterImage && <Flag className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
              </div>
              <div className="text-xs font-mono text-slate-400 truncate">
                {settings.accent === 'uk' ? w.uk || w.us : w.us || w.uk}
              </div>
              <p className="text-xs text-slate-600 line-clamp-1 mt-0.5">{w.senses[0]?.en || ''}</p>
            </div>
            <div className="flex flex-col gap-1 shrink-0">
              <button
                type="button"
                onClick={() => playWordAudio(w, settings.accent, settings.mediaBaseUrl)}
                className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700"
                title="播音"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => openEditModal(w)}
                className="p-1.5 rounded-lg bg-slate-100 text-slate-600"
                title="编辑 / 换图"
              >
                <ImageIcon className="w-3.5 h-3.5" />
              </button>
              {w.source === 'custom' && (
                <button
                  type="button"
                  onClick={() => handleSoftDelete(w.id)}
                  className="p-1.5 rounded-lg bg-rose-50 text-rose-600"
                  title="删除自录词"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 p-0 sm:p-4"
          onClick={() => setEditing(false)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#F8F7F4] p-5 max-h-[90vh] overflow-y-auto space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {isNewCustom ? '录入新词（无中文）' : `编辑 / 换图：${formWord}`}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="p-1.5 rounded-full bg-slate-200/70 text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={formWord}
                disabled={!isNewCustom}
                onChange={(e) => setFormWord(e.target.value)}
                placeholder="英文单词，如 compromise"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm disabled:bg-slate-100"
              />
              <button
                type="button"
                onClick={handleAutoFill}
                disabled={dictLoading || !formWord.trim()}
                className="flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold shrink-0 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{dictLoading ? '查询中…' : '自动补全'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={formUs}
                onChange={(e) => setFormUs(e.target.value)}
                placeholder="美音 IPA（如 /ˈkɑːmprəmaɪz/）"
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono"
              />
              <input
                type="text"
                value={formUk}
                onChange={(e) => setFormUk(e.target.value)}
                placeholder="英音 IPA"
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono"
              />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={formPos}
                onChange={(e) => setFormPos(e.target.value)}
                placeholder="词性 n./v."
                className="w-20 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs"
              />
              <input
                type="text"
                value={formDef}
                onChange={(e) => setFormDef(e.target.value)}
                placeholder="纯英文释义（严禁中文）"
                className="flex-1 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs"
              />
            </div>

            <input
              type="text"
              value={formEx}
              onChange={(e) => setFormEx(e.target.value)}
              placeholder="英文语境例句（选填，严禁中文）"
              className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs"
            />

            {/* Image URL or Local Compressed WebP Upload */}
            <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                配图设置（优先贴免版权图链 URL，零配额占用）
              </div>
              <input
                type="url"
                value={formImageUrl}
                onChange={(e) => {
                  setFormImageUrl(e.target.value);
                  if (e.target.value) setFormCustomImgData('');
                }}
                placeholder="粘贴图片 URL（Unsplash / Wikimedia 等）"
                className="w-full px-3 py-2 rounded-xl bg-[#F8F7F4] border border-slate-200 text-xs"
              />
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-200">
                  <Upload className="w-3.5 h-3.5" />
                  <span>上传本地图（自动压至 ≤40KB WebP）</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleUploadImage(e.target.files?.[0])}
                  />
                </label>
                {formCustomImgData && (
                  <button
                    type="button"
                    onClick={() => setFormCustomImgData('')}
                    className="text-xs text-rose-600"
                  >
                    清除本地图
                  </button>
                )}
              </div>
              {(formCustomImgData || formImageUrl) && (
                <img
                  src={formCustomImgData || formImageUrl}
                  alt="preview"
                  className="w-full aspect-[16/10] object-cover rounded-xl border border-slate-200"
                />
              )}
            </div>

            {editorMsg && <p className="text-xs text-emerald-700">{editorMsg}</p>}

            <button
              type="button"
              onClick={handleSave}
              className="w-full py-3 rounded-2xl bg-slate-900 text-white font-semibold text-sm active:scale-[0.98]"
            >
              保存到本地词库
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
