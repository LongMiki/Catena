import {groupPath} from '../../engines/groups';
import { useState, type DragEvent } from 'react';
import { ArchiveRestore, Boxes, Check, ChevronDown, ChevronRight, Eye, EyeOff, FileText, Files, HelpCircle, Image,
  Layers, Link2, ListTree, Lock, Unlock, Quote, Search, Sparkles, StickyNote, Type, type LucideIcon } from 'lucide-react';
import { useCatenaStore } from '../../store/useCatenaStore';
import { CARD_KINDS, BLOCK_LABELS, getCardDisplayTitle, getCurrentRevision, type Card, type CardKind } from '../../types/schema';
import { CARD_KIND_MIME, CARD_REF_MIME, type WorkspaceDispatch } from '../workspace/workspaceActions';
import { EmptyState } from '../workspace/EmptyState';

const KIND_ICONS: Record<CardKind, LucideIcon> = {
  fragment: StickyNote, source: Quote, image: Image, link: Link2, file: FileText,
  insight: Sparkles, question: HelpCircle, option: Layers, decision: Check, heading: Type
};

function dragItem(event: DragEvent, mime: string, value: string) {
  event.dataTransfer.setData(mime, value);
  event.dataTransfer.effectAllowed = 'copy';
}

export function LeftSidebar({ run }: { run: WorkspaceDispatch }) {
  const { mode, project, selection, sidebarLibrary: library, sidebarArchive: archive, collapsedGroupIds } = useCatenaStore();
  const isCanvas = mode === 'canvas';
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState('');
  const [kind,setKind] = useState(''), [group,setGroup] = useState(''), [privacy,setPrivacy] = useState('');
  const term = query.trim().toLocaleLowerCase();
  const matches = (card: Card) =>
    [getCardDisplayTitle(card), CARD_KINDS[card.kind].label, getCurrentRevision(card)?.body]
      .some((text) => text?.toLocaleLowerCase().includes(term));
  const cards = project.cards.filter((card) => card.archived === archive && matches(card) && (!kind || card.kind === kind) && (!group || groupPath(project.groups,card.group).includes(group)) && (!privacy || card.private === (privacy==='private')))
    .sort((a, b) => (b.layer ?? 0) - (a.layer ?? 0));
  const drawings=archive||kind||privacy?[]:(project.drawings??[]).filter(d=>
    (!group||groupPath(project.groups,d.group).includes(group))&&d.name.toLocaleLowerCase().includes(term)).sort((a,b)=>(b.layer??0)-(a.layer??0));
  const sectionId = project.report.sections.some((section) => section.id === target) ? target : project.report.sections[0]?.id;

  const layers=[...cards,...drawings].sort((a,b)=>(b.layer??0)-(a.layer??0));
  const layerDrag=(id:string)=>({draggable:!archive,
    onDragStart:(event:DragEvent) => {
      event.dataTransfer.setData('text/x-catena-layer', id);
      event.dataTransfer.effectAllowed = 'move';
    },
    onDragOver:(event:DragEvent) => {
      if (event.dataTransfer.types.includes('text/x-catena-layer')) event.preventDefault();
    },
    onDrop:(event:DragEvent) => {
      const moving = event.dataTransfer.getData('text/x-catena-layer');
      if (!moving || moving === id) return;
      event.preventDefault();
      event.stopPropagation();
      run('layer.reorder', { ids: [moving], beforeId: id });
    },});
  function renderLayer(d:typeof layers[number]){
    if('rev' in d)return layerRow(d);
    return <button key={'drawing:'+d.id} {...layerDrag('drawing:'+d.id)} data-testid={'layer-drawing-'+d.id} className="catena-layer-name drawing-row" aria-pressed={selection.drawingIds?.includes(d.id)??false} onClick={e=>run('drawing.select',{cardIds:e.shiftKey?selection.cardIds:[],ids:e.shiftKey?(selection.drawingIds?.includes(d.id)?selection.drawingIds.filter(id=>id!==d.id):[...(selection.drawingIds??[]),d.id]):[d.id]})}><Boxes size={13} aria-hidden="true"/>{d.name}{d.master?' · 主组件':d.source?' · 实例':''}</button>;
  }
  const layerRow = (card: Card) => <div key={card.id} className={`catena-layer-row${card.hidden ? ' is-hidden' : ''}`} {...layerDrag(card.id)}>
    <span className="catena-folio">{String(cards.indexOf(card) + 1).padStart(3, '0')}</span>
    <button className="catena-layer-name" data-testid={`layer-card-${card.id}`} aria-pressed={selection.cardIds.includes(card.id)}
      disabled={archive} onClick={(event) => run(event.shiftKey ? 'selection.toggleCard' : 'card.reveal', { cardId: card.id })}>
      <span className="catena-kind-dot" data-kind={card.kind} aria-hidden="true" />
      <span>{getCardDisplayTitle(card)}</span>
      {card.private && <Lock size={12} aria-label="私人" />}
    </button>
    {!archive && <button className="catena-layer-hide" data-testid={`layer-hide-${card.id}`}
      title={card.hidden ? '显示图层' : '隐藏图层'} aria-label={card.hidden ? '显示图层' : '隐藏图层'}
      aria-pressed={Boolean(card.hidden)} onClick={() => run('layer.hide', { cardId: card.id })}>
      {card.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
    </button>}
    {!archive && <button className="catena-layer-lock" data-testid={`layer-lock-${card.id}`}
      title={card.locked ? '解锁位置' : '锁定位置'} aria-label={card.locked ? '解锁位置' : '锁定位置'}
      aria-pressed={Boolean(card.locked)} onClick={() => run('layer.lock', { cardId: card.id })}>
      {card.locked ? <Lock size={12} /> : <Unlock size={12} />}
    </button>}
    {archive && <button title="恢复卡片" aria-label={`恢复 ${getCardDisplayTitle(card)}`}
      onClick={() => run('card.restore', { cardId: card.id })}><ArchiveRestore size={14} /></button>}
  </div>;

  function addReference(id: string, section: string | undefined) {
    const card = project.cards.find((item) => item.id === id);
    if (section && card && !card.archived && card.kind !== 'heading') {
      run('projection.add', { cardIds: [id], sectionId: section });
    }
  }

  return <aside className="catena-left-sidebar" aria-label={isCanvas ? '画布侧栏' : 'Aurea 侧栏'}>
    <div className="catena-side-tabs" aria-label="侧栏视图">
      <button data-testid="sidebar-outline" aria-pressed={!library} onClick={() => { run('sidebar.outline'); setQuery(''); }}>
        {isCanvas ? <><Layers size={12} aria-hidden="true" />图层</> : <><ListTree size={12} aria-hidden="true" />章节大纲</>}
      </button>
      <button data-testid="sidebar-library" aria-pressed={library} onClick={() => { run('sidebar.library'); setQuery(''); }}>
        {isCanvas ? <><Boxes size={12} aria-hidden="true" />组件库</> : <><Files size={12} aria-hidden="true" />可引用材料库</>}
      </button>
    </div>
    {(!library && isCanvas || library && !isCanvas) && <label className="catena-side-search">
      <Search size={14} /><input aria-label={isCanvas ? '搜索图层' : '搜索材料'} placeholder={isCanvas ? '搜索图层' : '搜索材料'}
        value={query} onChange={(event) => setQuery(event.target.value)} />
    </label>}
    {isCanvas && !library && <>
      <div className="layer-tally"><span>{cards.length} 张卡片 · {drawings.length} 个图形</span>
        {(selection.cardIds.length+(selection.drawingIds?.length??0))>0&&<b>已选 {selection.cardIds.length+(selection.drawingIds?.length??0)}</b>}</div>
      <details className="layer-filters"><summary>筛选图层</summary>
        <select aria-label="筛选类型" value={kind} onChange={e=>setKind(e.target.value)}><option value="">全部类型</option>{Object.entries(CARD_KINDS).map(([id,k])=><option key={id} value={id}>{k.label}</option>)}</select>
        <select aria-label="筛选分组" value={group} onChange={e=>setGroup(e.target.value)}><option value="">全部分组</option>{project.groups.map(g=><option key={g.id} value={g.id}>{g.title}</option>)}</select>
        <select aria-label="私人状态" value={privacy} onChange={e=>setPrivacy(e.target.value)}><option value="">全部卡片</option><option value="private">私人</option><option value="other">普通</option></select>
      </details>
      {(kind || group || privacy || query) && <button onClick={()=>{setKind('');setGroup('');setPrivacy('');setQuery('');}}>清除筛选</button>}
      <button className="catena-archive-switch" aria-pressed={archive} onClick={() => run('sidebar.archive')}>{archive ? '返回现用图层' : '查看归档'}</button>
      {!archive&&project.groups.filter(g=>!g.parentId).map(function branch(g):React.ReactNode{
        if(!layers.some(item=>groupPath(project.groups,item.group).includes(g.id)))return null;
        const open=!!term||!collapsedGroupIds.includes(g.id);
        return <section key={g.id} className="catena-layer-group">
          <div className="layer-branch">
            <button aria-expanded={open} onClick={()=>run('sidebar.group',{groupId:g.id})}>
              {open?<ChevronDown size={14}/>:<ChevronRight size={14}/>}{g.title}
            </button>
            <button aria-label={'选择整组 '+g.title} onClick={()=>run('group.select',{groupId:g.id})}>选组</button>
          </div>
          {open&&<div>{project.groups.filter(child=>child.parentId===g.id).map(branch)}
            {layers.filter(item=>item.group===g.id).map(renderLayer)}</div>}
        </section>;
      })}
      {layers.filter(item=>archive||!project.groups.some(group=>group.id===item.group)).map(renderLayer)}
      {!cards.length && !drawings.length && <EmptyState compact
        testId="empty-layers"
        title={archive ? '没有归档卡片' : (kind || group || privacy || query) ? '没有匹配的图层' : '还没有卡片'}
        actions={!archive && (kind || group || privacy || query)
          ? <button onClick={() => { setKind(''); setGroup(''); setPrivacy(''); setQuery(''); }}>清除筛选</button>
          : undefined}>
        {archive ? '归档的卡片会留在这里，可随时恢复。'
          : (kind || group || privacy || query) ? '换个关键词，或清除筛选后再看。'
            : '在画布上双击空白，或直接粘贴文字、链接和图片。'}
      </EmptyState>}
    </>}
    {isCanvas && library && <div className="catena-library-grid">
      {Object.entries(CARD_KINDS).map(([kind, definition]) => {
        const Icon = KIND_ICONS[kind as CardKind];
        return <button key={kind} data-testid={`component-${kind}`} data-kind={kind} draggable
          onDragStart={(event) => dragItem(event, CARD_KIND_MIME, kind)}
          onClick={() => run('note.new', { cardKind: kind as keyof typeof CARD_KINDS })}>
          <Icon size={14} aria-hidden="true" /><span>{definition.label}</span>
        </button>;
      })}
    </div>}
    {!isCanvas && !library && <>
      <button className="catena-layer-name" onClick={() => run('report.selectDocument')}>{project.report.title || '未命名成果'}</button>
      {project.report.sections.map((section, index) => <section key={section.id} className="catena-outline-section"
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData('text/x-catena-section', section.id);
          event.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes(CARD_REF_MIME) || event.dataTransfer.types.includes('text/x-catena-section')) event.preventDefault();
        }} onDrop={(event) => {
          event.preventDefault();
          const moving = event.dataTransfer.getData('text/x-catena-section');
          if (moving) {
            if (moving !== section.id) run('report.moveSection', { sectionId: moving, beforeId: section.id });
            return;
          }
          addReference(event.dataTransfer.getData(CARD_REF_MIME), section.id);
        }}>
        <div className="catena-outline-title">
          {!/^\s*\d{1,2}\s*[\/·]/.test(section.title) && <span className="catena-folio">{String(index + 1).padStart(2, '0')}</span>}
          <button className="catena-layer-name" onClick={() => run('report.openSection', { sectionId: section.id })}>{section.title || '未命名章节'}</button>
        </div>
        {section.blocks.map((block) => <button key={block.id} className="catena-outline-block"
          aria-pressed={selection.blockId === block.id}
          onClick={() => run('report.openBlock', { blockId: block.id })}>
          <span className="catena-outline-kind" aria-hidden="true">{BLOCK_LABELS[block.kind].slice(0, 2)}</span>
          <span>{block.heading || getCardDisplayTitle(project.cards.find((card) => card.id === block.refs[0]))}</span>
        </button>)}
      </section>)}
    </>}
    {!isCanvas && library && <>
      <label className="catena-material-target">加入章节<select value={sectionId ?? ''} onChange={(event) => setTarget(event.target.value)}>
        {project.report.sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
      </select></label>
      {project.cards.filter((card) => !card.archived && card.kind !== 'heading' && matches(card)).map((card) =>
        <button key={card.id} className="catena-material" draggable aria-label={`加入 ${getCardDisplayTitle(card)}`}
          disabled={!sectionId} onDragStart={(event) => dragItem(event, CARD_REF_MIME, card.id)}
          onClick={() => addReference(card.id, sectionId)}>
          <span>{getCardDisplayTitle(card)}</span>{card.private && <Lock size={12} aria-label="私人" />}
        </button>)}
    </>}
    <footer className="catena-side-foot" aria-label="品牌">
      <span>Catena · 纂</span>
      <span>本地优先</span>
    </footer>
  </aside>;
}
