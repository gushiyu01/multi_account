import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';

interface TagEditorProps {
  tags: string[];
  suggestions: string[];
  onChange: (tags: string[]) => void;
  disabled?: boolean;
}

const uniqueTags = (tags: string[]) => [...new Set(tags.map(tag => tag.trim()).filter(Boolean))];

function validateTags(tags: string[]) {
  if (tags.some(tag => tag.length > 30)) return '每个标签最多 30 个字符，请缩短后再添加。';
  if (tags.length > 20) return '每个账号空间最多添加 20 个标签，请先移除不需要的标签。';
  return '';
}

export function TagEditor({ tags, suggestions, onChange, disabled = false }: TagEditorProps) {
  const [draft, setDraft] = useState('');
  const draftRef = useRef('');
  const inputRef = useRef<HTMLInputElement>(null);
  const helpId = useId();
  const currentTags = uniqueTags(tags);
  const error = validateTags(uniqueTags([...currentTags, draft]));
  const available = uniqueTags(suggestions).filter(tag => !currentTags.includes(tag) && tag.length <= 30).slice(0, 8);

  useLayoutEffect(() => { inputRef.current?.setCustomValidity(error); }, [error]);

  function commit(extra = '') {
    if (disabled) return;
    const next = uniqueTags([...currentTags, draftRef.current, extra]);
    const message = validateTags(next);
    inputRef.current?.setCustomValidity(message);
    if (message) return;
    draftRef.current = '';
    setDraft('');
    if (next.length !== tags.length || next.some((tag, index) => tag !== tags[index])) onChange(next);
  }

  return <fieldset className="field tag-editor" disabled={disabled} onBlur={event => {
    // Keep edits pending while moving among chips and suggestions. Leaving the
    // editor (including clicking Save) commits the text before the next click.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) commit();
  }}>
    <legend>标签 <span>(可选)</span></legend>
    {currentTags.length > 0 && <div className="tag-editor-chips" aria-label="已添加标签">
      {currentTags.map(tag => <span className="tag-chip" key={tag} title={tag}><span>{tag}</span><button type="button" aria-label={`移除标签 ${tag}`} disabled={disabled} onClick={() => onChange(currentTags.filter(item => item !== tag))}><X size={12} /></button></span>)}
    </div>}
    <div className="tag-editor-input">
      <input ref={inputRef} aria-label="新标签" aria-describedby={helpId} aria-invalid={!!error} placeholder="输入标签，例如：工作、个人" value={draft} disabled={disabled} onChange={event => {
        draftRef.current = event.target.value;
        setDraft(event.target.value);
      }} onKeyDown={event => {
        if (event.key !== 'Enter') return;
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        commit();
      }} />
      <button type="button" className="button secondary small" disabled={disabled || !draft.trim() || !!error} onClick={() => { commit(); inputRef.current?.focus(); }}><Plus size={13} />添加标签</button>
    </div>
    <small id={helpId} className={error ? 'tag-editor-error' : ''} role={error ? 'alert' : undefined}>{error || '输入后按 Enter 或点击添加；最多 20 个标签，每个最多 30 个字符。'}</small>
    {available.length > 0 && <div className="tag-editor-suggestions"><span>已有标签</span><div>{available.map(tag => <button type="button" key={tag} title={`使用标签 ${tag}`} aria-label={`使用标签 ${tag}`} disabled={disabled || !!validateTags(uniqueTags([...currentTags, draft, tag]))} onClick={() => commit(tag)}>{tag}</button>)}</div></div>}
  </fieldset>;
}
