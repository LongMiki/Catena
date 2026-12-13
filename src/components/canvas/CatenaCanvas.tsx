import {getCurrentRevision as latestBody} from '../../types/schema';
import {groupPath} from '../../engines/groups';
import {selectionBuffer,transferSelection,offerSelection,requestSelection} from '../../engines/transfer';
import {
  applyNodeChanges, Background, BackgroundVariant, MarkerType, ReactFlow, ReactFlowProvider, SelectionMode, useReactFlow, useStoreApi,
  useViewport,
  type Connection, type EdgeChange, type Node, type NodeChange, type NodeMouseHandler, type OnNodeDrag, type XYPosition
} from '@xyflow/react';
import {
  Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode
} from 'react';
import { Maximize2, Minus, Plus, Redo2, StickyNote, Undo2 } from 'lucide-react';
import { isModifier, isTextEditingElement, type ActionDefinition } from '../../engines/actions';
import { getRelatedCardIds, hasDriftedOrigins } from '../../engines/relations';
import { getProjectableCardIds } from '../../engines/selection';
import { buildReview } from '../../engines/review';
import { LeftSidebar } from '../sidebar/LeftSidebar';
import { RightInspector, type InspectorPeek } from '../inspector/RightInspector';
import { ACTION_REGISTRY, CARD_KIND_MIME, workspaceActions, type WorkspaceCommand } from '../workspace/workspaceActions';
import { useCatenaStore } from '../../store/useCatenaStore';
import { CARD_KINDS, CANVAS_PRESETS, DEFAULT_CANVAS_SETTINGS, getCurrentRevision, getLiveCard, RELATION_LABELS, type Card, type Project, type RelationType } from '../../types/schema';
import { downloadProjectFile } from '../../engines/projectFiles';
import { toPng, toSvg } from 'html-to-image';
import { CanvasCommands, CatenaCardNode, type CardNode } from './CatenaCardNode';
import { SemanticEdge, RELATION_COLORS, type CanvasEdge } from './SemanticEdge';
import { CaptureComposer } from './CaptureComposer';
import { computeGuides, type GuideResult } from './alignment';
import { DrawingNode, useDrawingStudio, type ShapeNode } from './DrawingStudio';
import { resolvedDrawing } from '../../engines/drawings';
import { ProjectionPanel } from '../inspector/ProjectionPanel';
import '@xyflow/react/dist/style.css';
import './canvas.css';

type GroupNode = Node<{ label: string }, 'group'>;
type CanvasNode = CardNode | GroupNode | ShapeNode;
import {SelectionFrame,frameItems,bounds,type Box} from './SelectionFrame';
type Command = WorkspaceCommand & {
  boxes?:Record<string,Box>;
  positions?: Record<string, XYPosition>;
  connection?: Connection;
  returnFocus?: boolean;
  clipboard?: { text: string; files: File[] };
};
type Menu = { x: number; y: number; cardId?: string; edgeId?: string };
const nodeTypes = { card: CatenaCardNode };
const edgeTypes = { semantic: SemanticEdge };

/** React Flow hands over a mouse or touch event; both can report a position. */
function pointerOf(event: unknown): { x: number; y: number } | null {
  const candidate = event as {
    clientX?: number; clientY?: number;
    changedTouches?: ArrayLike<{ clientX: number; clientY: number }>;
  };
  if (typeof candidate.clientX === 'number' && typeof candidate.clientY === 'number') {
    return { x: candidate.clientX, y: candidate.clientY };
  }
  const touch = candidate.changedTouches?.[0];
  return touch ? { x: touch.clientX, y: touch.clientY } : null;
}

/**
 * Icon-only toolbar affordances. The accessible name comes from the action label,
 * so pointer users get a compact bar while assistive tech and tests still see the
 * documented action name.
 */
const TOOLBAR_ICONS: Record<string, ReactNode> = {
  'note.new': <StickyNote size={14} aria-hidden="true" />,
  'history.undo': <Undo2 size={14} aria-hidden="true" />,
  'history.redo': <Redo2 size={14} aria-hidden="true" />,
  'view.zoomOut': <Minus size={14} aria-hidden="true" />,
  'view.zoomIn': <Plus size={14} aria-hidden="true" />,
  'view.fitAll': <Maximize2 size={14} aria-hidden="true" />
};

/** The signature chain, always visible: capture → relation → expression → review → release. */
function CanvasChainBar({ project, run }: { project: Project; run: (id: string, details?: WorkspaceCommand) => void }) {
  const review = useMemo(() => buildReview(project), [project]);
  const cards = project.cards.filter((card) => !card.archived).length;
  const blocks = project.report.sections.reduce((total, section) => total + section.blocks.length, 0);
  const pending = review.affectedBlocks.length + review.staleAnchors.length +
    review.notes.length + review.brokenRefs.length;
  const latest = project.releases[project.releases.length - 1];
  const stages = [
    { id: 'capture', label: '捕获', count: cards, action: 'capture.focus', title: '聚焦捕获条' },
    { id: 'relations', label: '关系', count: project.relations.length, action: 'view.fitAll', title: '查看关系全图' },
    { id: 'express', label: '表达', count: blocks, action: 'mode.report', title: '打开 Aurea 草稿' },
    { id: 'review', label: '复核', count: pending, action: 'review.open', title: '打开作者复核' },
    { id: 'publish', label: '发布', count: project.releases.length, action: 'mode.publish', title: '预览与发布' }
  ];
  return <nav className="canvas-chainbar" aria-label="研究链路">
    <span className="canvas-chainbar-label">链路</span>
    {stages.map((stage, index) => <Fragment key={stage.id}>
      {index > 0 && <span className="chain-link" aria-hidden="true" />}
      <button title={stage.title} onClick={() => run(stage.action)}>
        <span className="chain-no">{String(index + 1).padStart(2, '0')}</span>
        <span>{stage.label}</span>
        <b>{stage.count}</b>
      </button>
    </Fragment>)}
    <span className="canvas-chainbar-version">{latest ? `已冻结 V${latest.version}` : '未冻结'}</span>
  </nav>;
}


function makeNodes(project: Project, editing: string | null, selected: string[], visible: Set<string> | null, heights: Record<string,number>): CanvasNode[] {
  const cards = project.cards.filter((card) => !card.archived && !card.hidden && (!visible || visible.has(card.id)));
  const groups: GroupNode[] = [];
  const parents = new Map<string, GroupNode>();
  for (const group of project.groups) {
    if(group.parentId)continue;
    const members = cards.filter((card) => groupPath(project.groups,card.group).at(-1) === group.id);
    const objects=[...members,...(visible?[]:(project.drawings??[]).filter(d=>groupPath(project.groups,d.group).at(-1)===group.id).map(d=>resolvedDrawing(d,project.drawings!)))];
    if (!objects.length) continue;
    const x = Math.min(...objects.map(obj => obj.x)) - 20;
    const y = Math.min(...objects.map(obj => obj.y)) - 35;
    const width = Math.max(...objects.map(obj => obj.x + obj.w)) - x + 20;
    const height = Math.max(...objects.map(obj => obj.y + (heights[obj.id] ?? obj.h))) - y + 20;
    const node: GroupNode = {
      id: `group:${group.id}`, type: 'group', data: { label: group.title }, selectable: false, zIndex: 2,
      draggable: members.some(card => card.locked) ? false : undefined, position: { x, y }, className: 'canvas-group', style: { width, height },
      ariaLabel: group.title, dragHandle: '.canvas-group-label'
    };
    groups.push(node);
    parents.set(group.id, node);
  }
  return [...groups, ...cards.map((card): CardNode => {
    const parent = card.group ? parents.get(groupPath(project.groups,card.group).at(-1)!) : undefined;
    return {
      id: card.id, type: 'card', data: { card, editing: editing === card.id, drifted: hasDriftedOrigins(project, card.id) },
      parentId: parent?.id, position: { x: card.x - (parent?.position.x ?? 0), y: card.y - (parent?.position.y ?? 0) },
      /**
       * Kept in sync with the store: if React Flow believes the node is not
       * selected while the store says it is, it keeps emitting select changes and
       * the card's selection ring blinks on and off.
       */
      selected: selected.includes(card.id),
      draggable: editing === card.id || card.locked ? false : undefined, zIndex: card.layer,
      measured: heights[card.id] ? {width:card.w,height:heights[card.id]} : undefined,
      style: { width: card.w, minHeight: Math.max(card.h, editing === card.id ? 165 : 76) }
    };
  })];
}

function CanvasGroup({ data }: { data: GroupNode['data'] }) {
  return <div className="canvas-group-label">{data.label}</div>;
}

const canvasNodeTypes = { ...nodeTypes, group: CanvasGroup, drawing:DrawingNode };

function CanvasSurface() {
  const { project, selection, toastMessage, returnBlockId, lowPerf } = useCatenaStore();
  const canvasSettings = project.canvas ?? DEFAULT_CANVAS_SETTINGS;
  const canvasColor = canvasSettings.background === 'custom' && /^#[0-9a-f]{6}$/i.test(canvasSettings.custom)
    ? canvasSettings.custom
    : CANVAS_PRESETS[canvasSettings.background === 'custom' ? 'paper' : canvasSettings.background].color;
  const canvasRgb = canvasColor.slice(1).match(/../g)?.map((part) => parseInt(part, 16)) ?? [247, 247, 243];
  const canvasLum = (0.2126 * canvasRgb[0] + 0.7152 * canvasRgb[1] + 0.0722 * canvasRgb[2]) / 255;
  const darkCanvas = canvasLum < 0.42;
  const gridColor = darkCanvas ? 'rgba(255, 253, 248, .26)'
    : canvasColor === '#F4F5F6' ? '#D3DAE2'
    : canvasColor === '#EDF1F5' ? '#C9D6E3'
    : '#D5CDBA';
  const flow = useReactFlow<CanvasNode, CanvasEdge>();
  const flowStore = useStoreApi<CanvasNode, CanvasEdge>();
  const viewport = useViewport();
  const studio=useDrawingStudio();
  const [guides, setGuides] = useState<GuideResult>({ vx: null, hy: null, snapX: null, snapY: null });
  const guideRef = useRef<GuideResult>({ vx: null, hy: null, snapX: null, snapY: null });
  const autoPerfChecked = useRef(false);

  // Low-performance mode: if the first idle frames on this machine are already
  // slow (>40ms p95), drop shadows, guides and layer promotion instead of
  // waiting for the author to complain. Skipped in automation and never
  // overrides an explicit choice.
  useEffect(() => {
    if (autoPerfChecked.current || lowPerf || navigator.webdriver) return;
    autoPerfChecked.current = true;
    let raf = 0;
    const gaps: number[] = [];
    let last = performance.now();
    const timer = window.setTimeout(() => {
      const tick = (now: number) => {
        gaps.push(now - last);
        last = now;
        if (gaps.length < 40) { raf = requestAnimationFrame(tick); return; }
        const sorted = [...gaps].sort((a, b) => a - b);
        const p95 = sorted[Math.floor(sorted.length * 0.95)];
        if (p95 > 40) useCatenaStore.getState().setLowPerf(true);
      };
      raf = requestAnimationFrame(tick);
    }, 900);
    return () => { window.clearTimeout(timer); cancelAnimationFrame(raf); };
  }, [lowPerf]);
  /**
   * Re-rendering the canvas on every pointer frame fights React Flow's own drag
   * baseline and makes the card fall behind the cursor. Guides only move when the
   * matched alignment changes, so only then is a render worth it.
   */
  const applyGuides = (next: GuideResult) => {
    const prev = guideRef.current;
    if (prev.vx === next.vx && prev.hy === next.hy && prev.spacing?.axis===next.spacing?.axis && prev.spacing?.gap===next.spacing?.gap) return;
    guideRef.current = next;
    setGuides(next);
  };
  const root = useRef<HTMLDivElement>(null);
  const copied = selectionBuffer;
  const pointer = useRef<XYPosition | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const menuElement = useRef<HTMLDivElement>(null);
  const menuOpener = useRef<HTMLElement | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [focus, setFocus] = useState<string[] | null>(null);
  const [peek, setPeek] = useState<InspectorPeek | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [tool, setTool] = useState<'select' | 'hand' | 'connect'>('select');
  const [connectionStart, setConnectionStart] = useState<string | null>(null);
  const [spacePan, setSpacePan] = useState(false);
  const [message, setMessage] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [reveal, setReveal] = useState<string | null>(() => useCatenaStore.getState().selection.cardIds[0] ?? null);
  const [savedView] = useState(() => {
    try {
      const value = JSON.parse(localStorage.getItem('catena.viewport.' + project.id) ?? 'null');
      if (value && [value.x, value.y, value.zoom].every(Number.isFinite) && value.zoom >= .12 && value.zoom <= 4) return { x: Number(value.x), y: Number(value.y), zoom: Number(value.zoom) };
    } catch { /* Local preferences can be unavailable. */ }
    return undefined;
  });
  const [viewStack,setViewStack]=useState<(typeof viewport)[]>([]);
  useEffect(()=>setViewStack([]),[project.id]);
  function rememberView(){
    const current=flow.getViewport();
    setViewStack(stack=>{
      const last=stack.at(-1);
      if(last&&last.zoom===current.zoom&&last.x===current.x&&last.y===current.y)return stack;
      return [...stack.slice(-19),current];
    });
  }
  // Programmatic camera changes do not always emit a pointer move-end.
  useEffect(()=>{
    if(focus||!flow.viewportInitialized)return;
    const storeView=()=>{
      try{localStorage.setItem('catena.viewport.'+project.id,JSON.stringify(flow.getViewport()));}
      catch{/* Optional browser preference. */}
    };
    const timer=window.setTimeout(storeView,160);
    window.addEventListener('pagehide',storeView);
    return ()=>{window.clearTimeout(timer);window.removeEventListener('pagehide',storeView);};
  },[flow,flow.viewportInitialized,focus,project.id,viewport.x,viewport.y,viewport.zoom]);
  const previousView = useRef<typeof viewport | null>(null);
  const [guidesEnabled, setGuidesEnabled] = useState(true);
  const fitOnMount = useRef(reveal === null && !savedView).current;
  const revealCard = reveal ? getLiveCard(project, reveal) : null;
  const [relationType, setRelationType] = useState<RelationType>('related_to');
  const visible = useMemo(() => focus ? new Set([...focus, ...getRelatedCardIds(project, focus)]) : null, [project, focus]);
  const [heights,setHeights] = useState<Record<string,number>>({});
  const baseNodes = useMemo(() => {
    const nodes=makeNodes(project, editing, selection.cardIds, visible,heights);
    if(!visible) for(const item of project.drawings??[]) {
      let d=resolvedDrawing(item,project.drawings!);
      if((d.kind==='arrow'||d.kind==='line')&&d.points.some(p=>p.binding)){
        const ends=d.points.map(p=>{
          const b=p.binding;
          const card=b&&project.cards.find(c=>c.id===b.id&&!c.archived);
          const target=b&&project.drawings?.find(t=>'drawing:'+t.id===b.id);
          const rect=card?{...card,h:heights[card.id]??card.h}:target?resolvedDrawing(target,project.drawings!):null;
          return rect&&b?{x:rect.x+rect.w*b.u,y:rect.y+rect.h*b.v}:{x:d.x+d.w*p.x/100,y:d.y+d.h*p.y/100};
        });
        const x=Math.min(...ends.map(p=>p.x)),y=Math.min(...ends.map(p=>p.y));
        const w=Math.max(2,...ends.map(p=>p.x-x)),h=Math.max(2,...ends.map(p=>p.y-y));
        d={...d,x,y,w,h,points:d.points.map((p,i)=>({...p,x:(ends[i].x-x)*100/w,y:(ends[i].y-y)*100/h}))};
      }
      nodes.push({id:'drawing:'+d.id,type:'drawing',position:{x:d.x,y:d.y},data:{drawing:d},
        connectable:false,zIndex:d.layer??0,selected:selection.drawingIds?.includes(d.id)??false,style:{width:d.w,height:d.h},ariaLabel:d.name});
    }
    return nodes;
  }, [project, editing, selection.cardIds,selection.drawingIds, visible,heights]);
  /**
   * React Flow owns the live node positions. The store is only written on drag
   * stop, so a pointer move never has to round-trip through Zustand and Immer.
   * Selection is not part of a node object any more: the card reads it from the
   * store itself, otherwise every click rebuilt every node.
   */
  const [nodes, setNodes] = useState<CanvasNode[]>(baseNodes);
  const baseRef = useRef(baseNodes);
  baseRef.current = baseNodes;
  const draggingRef = useRef(false);
  const [dropGroup,setDropGroup] = useState<string | null>(null);
  /**
   * Proportional scaling for a multi-card selection (Figma's corner handles).
   * The store is written once on release, so the history keeps one entry.
   */
  const contextual=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const surface=root.current,bar=contextual.current;
    if(!surface||!bar||draggingRef.current)return;
    const place=()=>{
      if(draggingRef.current)return;
      const items=frameItems(nodes);
      if(!items.length)return;
      const rect=surface.getBoundingClientRect(),w=bar.offsetWidth,h=bar.offsetHeight;
      const left=12,right=Math.max(left,rect.width-w-12);
      const top=(surface.querySelector('.canvas-toolbar')?.getBoundingClientRect().bottom??rect.top+50)-rect.top+10;
      const bottom=Math.max(top,(surface.querySelector('.canvas-composer')?.getBoundingClientRect().top??rect.bottom)-rect.top-h-12);
      const boxes=items.map(item=>{
        const b=bounds([item]),x=viewport.x+b.x*viewport.zoom,y=viewport.y+b.y*viewport.zoom;
        return {x:x-12,y:y-12,right:x+b.w*viewport.zoom+12,bottom:y+b.h*viewport.zoom+12};
      });
      let best=Infinity;
      for(const [x,y] of [[left,bottom],[right,bottom],[left,top],[right,top],[left,(top+bottom)/2],[right,(top+bottom)/2]]){
        const overlap=boxes.reduce((sum,b)=>sum+
          Math.max(0,Math.min(b.right,x+w)-Math.max(x,b.x))*Math.max(0,Math.min(b.bottom,y+h)-Math.max(y,b.y)),0);
        if(overlap<best){
          best=overlap;
          Object.assign(bar.style,{left:x+'px',top:y+'px',bottom:'auto'});
        }
        if(!best)break;
      }
    };
    place();
    const observer=new ResizeObserver(place);
    observer.observe(surface);observer.observe(bar);
    return ()=>observer.disconnect();
  },[nodes,viewport.x,viewport.y,viewport.zoom,editing,selection.kind]);
  const scaleBox = useMemo(() => {
    if (selection.kind !== 'cards' || selection.cardIds.length < 2) return null;
    const cards = project.cards.filter((card) => selection.cardIds.includes(card.id) && !card.archived && !card.hidden);
    if (cards.length < 2) return null;
    return {
      x0: Math.min(...cards.map((card) => card.x)),
      y0: Math.min(...cards.map((card) => card.y)),
      x1: Math.max(...cards.map((card) => card.x + card.w)),
      y1: Math.max(...cards.map((card) => card.y + (heights[card.id] ?? card.h))),
      cards
    };
  }, [project.cards, selection.kind, selection.cardIds, heights]);
  const [scaleRect, setScaleRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const scaleDrag = useRef<{ corner: string; startX: number; startY: number; box: NonNullable<typeof scaleBox>; rect: { x: number; y: number; w: number; h: number } } | null>(null);
  const screenBox = (box: NonNullable<typeof scaleBox>) => ({
    x: box.x0 * viewport.zoom + viewport.x,
    y: box.y0 * viewport.zoom + viewport.y,
    w: (box.x1 - box.x0) * viewport.zoom,
    h: (box.y1 - box.y0) * viewport.zoom
  });
  const startScale = (corner: string, event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scaleBox) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = screenBox(scaleBox);
    scaleDrag.current = { corner, startX: event.clientX, startY: event.clientY, box: scaleBox, rect };
    setScaleRect(rect);
  };
  const moveScale = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = scaleDrag.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    let { x, y, w, h } = drag.rect;
    if (drag.corner.includes('e')) w = Math.max(24, drag.rect.w + dx);
    if (drag.corner.includes('s')) h = Math.max(24, drag.rect.h + dy);
    if (drag.corner.includes('w')) { w = Math.max(24, drag.rect.w - dx); x = drag.rect.x + drag.rect.w - w; }
    if (drag.corner.includes('n')) { h = Math.max(24, drag.rect.h - dy); y = drag.rect.y + drag.rect.h - h; }
    setScaleRect({ x, y, w, h });
  };
  const endScale = () => {
    const drag = scaleDrag.current;
    const rect = scaleRect;
    scaleDrag.current = null;
    setScaleRect(null);
    if (!drag || !rect) return;
    const baseW = Math.max(1, (drag.box.x1 - drag.box.x0) * viewport.zoom);
    const baseH = Math.max(1, (drag.box.y1 - drag.box.y0) * viewport.zoom);
    const factor = Math.min(5, Math.max(0.2, Math.max(rect.w / baseW, rect.h / baseH)));
    const anchorX = drag.corner.includes('w') ? drag.box.x1 : drag.box.x0;
    const anchorY = drag.corner.includes('n') ? drag.box.y1 : drag.box.y0;
    const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const card of drag.box.cards) {
      const height = heights[card.id] ?? card.h;
      boxes[card.id] = {
        x: anchorX + (card.x - anchorX) * factor,
        y: anchorY + (card.y - anchorY) * factor,
        w: card.w * factor,
        h: height * factor
      };
    }
    useCatenaStore.getState().scaleSelection(boxes);
  };
  /**
   * The rendered node trails the pointer by one React commit, so the last pointer
   * delta never reaches `node.position`. Recording the pointer and the positions
   * at drag start lets the drop land exactly where the cursor was released.
   */
  const dragOrigin = useRef<{ x: number; y: number; view:XYPosition;positions: Map<string, XYPosition> } | null>(null);
  /** Captured at pointer down, before React Flow's drag activation distance. */
  const pressRef = useRef<{ x: number; y: number; view:XYPosition;positions: Map<string, XYPosition> } | null>(null);
  const fixedAxis = useRef<'x'|'y'|null>(null);
  const constrain = (id:string, position:XYPosition):XYPosition => {
    const axis=fixedAxis.current, start=pressRef.current?.positions.get(id);
    return axis && start ? {...position,[axis]:start[axis]} : position;
  };
  /**
   * Layout effect, not effect: the rebuild must land before paint, otherwise the
   * stale pre-drag transform is painted for one frame when a drag ends.
   */
  useLayoutEffect(() => {
    if (draggingRef.current) return;
    setNodes(baseNodes);
  }, [baseNodes]);
  const edges = useMemo((): CanvasEdge[] => {
    const nodeIds = new Set(baseNodes.map((node) => node.id));
    return project.relations.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to)).map((edge) => ({
      id: edge.id, type: 'semantic', source: edge.from, target: edge.to,
      selected: selection.edgeId === edge.id, data: { relation: edge },
      ariaLabel: RELATION_LABELS[edge.type],
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: RELATION_COLORS[edge.type] }
    }));
  }, [baseNodes, project.relations, selection.edgeId]);

  type State = ReturnType<typeof useCatenaStore.getState>;
  const action = (
    id: string, label: string, run: (state: State, details: Command) => void,
    available: (state: State, details?: Command) => boolean = () => true, shortcut = '',
    match?: ActionDefinition<State>['match'], palette = Boolean(shortcut)
  ): ActionDefinition<State> => ({
    id, label, group: id.startsWith('view.') ? '历史与视图' : id.startsWith('ui.') || id.startsWith('tool.') ||
      id.startsWith('selection.') || id === 'card.edit' ? '选择与编辑' : id.startsWith('projection.') ? '同源表达' : '捕获与组织',
    shortcut, palette, available, match,
    run: (state, details) => run(state, details ?? {})
  });
  const hasCards = (state: State) => state.selection.cardIds.length > 0;
  const hasObjects=(state:State)=>hasCards(state)||!!state.selection.drawingIds?.length;
  const singleCard = (state: State) => state.selection.cardIds.length === 1;
  const fitCards = () => Boolean(baseNodes.length);
  const exportMarkdown = (cards: Card[]) => {
    if (!cards.length) return;
    const body = cards.map((card) => {
      const revision = getCurrentRevision(card);
      return [`## ${card.title || CARD_KINDS[card.kind].label}`, revision?.body ?? '',
        revision?.source ? `> 来源：${revision.source}` : ''].filter(Boolean).join('\n\n');
    }).join('\n\n---\n\n');
    downloadProjectFile(`Catena-卡片-${new Date().toISOString().slice(0, 10)}.md`,
      new Blob([body], { type: 'text/markdown;charset=utf-8' }));
  };
  const exportCanvasImage = async (format: 'png' | 'svg') => {
    const surface = root.current;
    if (!surface) return;
    const chrome = ['canvas-toolbar', 'canvas-composer', 'canvas-context-toolbar', 'canvas-menu',
      'canvas-notice', 'canvas-hint', 'canvas-empty-state', 'canvas-scale-box', 'canvas-scale-handle',
      'canvas-chainbar'];
    const options = {
      backgroundColor: canvasColor,
      pixelRatio: 2,
      filter: (node: HTMLElement) => !(node instanceof HTMLElement) || !chrome.some((name) => node.classList.contains(name))
    };
    // Editor affordances (handles, selection rings) must not be part of the image.
    surface.classList.add('is-exporting');
    try {
      const dataUrl = format === 'png' ? await toPng(surface, options) : await toSvg(surface, options);
      const anchor = document.createElement('a');
      anchor.href = dataUrl;
      anchor.download = `Catena-画布-${new Date().toISOString().slice(0, 10)}.${format}`;
      anchor.click();
    } catch (error) {
      // A cross-origin image would make the rasteriser fail; leave the canvas as is.
      console.error('canvas export failed', error);
    } finally {
      surface.classList.remove('is-exporting');
    }
  };
  const plain = (key: string, shift = false) => (event: KeyboardEvent) =>
    !isModifier(event) && !event.altKey && event.shiftKey === shift && event.key.toLowerCase() === key;
  function fitObjects(selectedOnly:boolean){
    const source=focus&&!selectedOnly?makeNodes(project,editing,[],null,heights):nodes;
    const items=frameItems(selectedOnly?source:source.map(n=>({...n,selected:true})));
    if(focus&&!selectedOnly)for(const raw of project.drawings??[]){
      const d=resolvedDrawing(raw,project.drawings!);
      items.push({...d,rotation:d.rotation??0,card:false});
    }
    if(!items.length)return;
    rememberView();
    const {x,y,w,h}=bounds(items);
    void flow.fitBounds({x,y,width:w,height:h},{padding:.2,duration:0});
  }
  const focusCanvas = () => root.current?.focus({ preventScroll: true });
  const closeMenu = () => {
    setMenu(null);
    const opener = menuOpener.current;
    menuOpener.current = null;
    if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    else focusCanvas();
  };
  const actions = [
    ...workspaceActions((id) => { setFocus(null); setPeek(null); setReveal(id); })
      .filter((item) => item.id === 'card.reveal' || item.id === 'card.restore'),
    action('note.new', '新建笔记', (state, details) => {
      setPeek(null);
      setFocus(null);
      setEditing(state.addCard(details.cardKind ?? 'fragment', '', details.pos ?? flow.screenToFlowPosition({
        x: (root.current?.getBoundingClientRect().left ?? 0) + (root.current?.clientWidth ?? 480) / 2,
        y: (root.current?.getBoundingClientRect().top ?? 0) + (root.current?.clientHeight ?? 360) / 2
      })));
    }, undefined, 'N', plain('n')),
    action('card.edit', '编辑卡片', (state, details) => {
      const id = details.cardId ?? state.selection.cardIds[0];
      if (id) { state.setSelectionCards([id]); setEditing(id); }
    }, (state, details) => details?.cardId ? Boolean(getLiveCard(state.project, details.cardId)) : singleCard(state),
    'Enter', plain('enter')),
    action('card.finishEdit', '完成编辑', (state, details) => {
      if (!details.cardId) {
        root.current?.querySelector<HTMLFormElement>('.canvas-card-editor')?.requestSubmit();
        return;
      }
      if (details.cardId && details.body !== undefined) state.updateCardBody(details.cardId, details.body, undefined, details.title);
      setEditing(null);
      if (details.returnFocus && !document.querySelector('dialog[open]')) focusCanvas();
    }, () => Boolean(editing), 'Ctrl/⌘ Enter（内联编辑）', undefined, false),
    action('card.excerpt', '摘取选段', (state, details) => {
      if (details.cardId && details.body !== undefined && details.excerpt &&
          state.excerptCard(details.cardId, details.body, details.excerpt, details.title)) {
        setEditing(null);
        setFocus(null);
        setMessage('已摘取原文选段');
        focusCanvas();
      } else setMessage('请先选中要摘取的正文');
    }, () => Boolean(editing), 'Alt E', undefined, false),
    ...(['trace', 'used'] as const).map((kind) => action(`card.${kind}`, kind === 'trace' ? '出处回查' : '引用去向', (state, details) => {
      const id = details.cardId ?? state.selection.cardIds[0];
      if (id) { state.setSelectionCards([id]); setPeek({ kind, id }); }
    }, (state, details) => Boolean(details?.cardId) || singleCard(state), '', undefined, true)),
    action('card.move', '移动卡片', (state, details) => {
      if (details.positions) state.moveCards(details.positions,details.groupId);
    }),
    action('capture.file', '添加文件', () => fileInput.current?.click()),
  action('capture.focus', '聚焦捕获条', () => {
    (document.querySelector('[data-testid="composer-input"]') as HTMLTextAreaElement | null)?.focus();
  }),
    action('selection.scale','等比缩放选区',(state,{boxes})=>{if(boxes)state.scaleSelection(boxes);}),
    action('card.copySelection', '复制选区', state => {
      offerSelection({token:crypto.randomUUID(),project:state.project,ids:[...state.selection.cardIds],drawings:state.selection.drawingIds??[]});
    },hasObjects),
    action('card.copyText','复制正文为文本',state=>{
      const text=state.project.cards.filter(c=>state.selection.cardIds.includes(c.id)&&!c.archived&&!c.private&&!c.aiDraft)
        .map(c=>[c.title,latestBody(c)?.body].filter(Boolean).join('\n')).join('\n\n');
      if(!text||!navigator.clipboard){setPasteError('没有可复制的公开正文或剪贴板不可用');return;}
      void navigator.clipboard.writeText(text).then(()=>setMessage('已复制正文')).catch(()=>setPasteError('请允许剪贴板写入'));
    },state=>hasCards(state)&&!state.project.cards.some(c=>state.selection.cardIds.includes(c.id)&&(c.private||c.aiDraft)), '',undefined,true),
    action('card.pasteSelection','粘贴卡片副本',(state,{value}) => {
      if(value&&copied.current?.token!==value){
        const target=state.project.id;
        void requestSelection(value).then(data=>{
          const current=useCatenaStore.getState();
          if(current.project.id!==target||current.switchingProject)return;
          copied.current=data;
          ACTION_REGISTRY.execute('card.pasteSelection',current);
        }).catch(()=>setPasteError('请保持原窗口打开，确认已保存后重新复制。'));
        return;
      }
      const data = copied.current, rect = root.current?.getBoundingClientRect();
      if(!data||!rect)return;
      const pos=flow.screenToFlowPosition(pointer.current ?? {x:rect.left+rect.width/2,y:rect.top+rect.height/2});
      if(data.project.id===state.project.id){state.duplicateCards(data.ids,pos,data.project,data.drawings);return;}
      const target=state.project.id;
      void transferSelection(data,target).then(source=>{
        const current=useCatenaStore.getState();
        if(current.project.id===target&&!current.switchingProject)current.duplicateCards(data.ids,pos,source,data.drawings);
      }).catch(()=>setPasteError('跨项目粘贴失败，请检查原附件和本地空间。'));
    }),
    action('relation.reconnect','调整连线端点',(state,{edgeId,connection}) => {
      if (edgeId && connection) state.reconnectRelation(edgeId,connection.source,connection.target);
    }),
    action('card.paste', '粘贴捕获', (state, { clipboard,pos }) => {
      if (!clipboard) return;
      setPasteError('');
      setMessage('');
      const bounds = root.current?.getBoundingClientRect();
      if (!bounds) return;
      const center = flow.screenToFlowPosition({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
      const position = pos ? {...pos} : { x: center.x - 125, y: center.y - 86 };
      const columns = clipboard.files.length > 1 ? 2 : 1;
      const rows = Math.ceil(Math.max(1, clipboard.files.length) / columns);
      while (!pos && state.project.cards.some((card) => !card.archived &&
        card.x < position.x + 274 * columns - 24 && card.x + card.w > position.x &&
        card.y < position.y + 196 * rows - 24 && card.y + card.h > position.y)) position.y += 196;
      const oversized = clipboard.files.filter(file=>file.size > 3 * 1024 * 1024);
      const skipped = oversized.map(file=>'「'+file.name+'」超过 3 MB，已跳过').join('；');
      if (skipped) setPasteError(skipped);
      const accepted = clipboard.files.filter(file=>!oversized.includes(file));
      if (clipboard.files.length && !accepted.length) return;
      void state.captureClipboard({...clipboard,files:accepted}, position).then((ids) => {
        if (!ids.length || useCatenaStore.getState().project.id !== state.project.id) return;
        setFocus(null);
        setReveal(ids[0]);
        if (skipped) setPasteError('已添加 '+accepted.map(file=>file.name).join('、')+'。'+skipped);
        setMessage(ids.length === 1 ? '已捕获剪贴板内容' : `已捕获 ${ids.length} 个附件`);
      }).catch((error: unknown) => setPasteError(error instanceof Error ? error.message : '无法捕获剪贴板内容'));
    }, (state) => !state.switchingProject && !state.projectLoading),
    action('relation.connect', '创建连线', (state, details) => {
      const connection = details.connection;
      if (connection) {
        const id = state.connectCards(connection.source, connection.target, relationType);
        if (id) setPeek(null);
      } else { setConnectionStart(null); setTool(tool === 'connect' ? 'select' : 'connect'); focusCanvas(); }
    }, undefined, 'C', plain('c')),
    action('relation.pickEndpoint', '选择连线端点', (state, { cardId }) => {
      if (!cardId || tool !== 'connect') return;
      if (connectionStart && connectionStart !== cardId) {
        ACTION_REGISTRY.execute('relation.connect', state, {
          connection: { source: connectionStart, target: cardId, sourceHandle: null, targetHandle: null }
        } as Command);
        setConnectionStart(null);
        setTool('select');
      } else {
        setConnectionStart(cardId);
        state.setSelectionCards([cardId]);
      }
    }),
    action('relation.createBetweenSelected', '关联所选卡片', (state) => {
      const [from, to] = state.selection.cardIds;
      if (state.connectCards(from, to, relationType)) setPeek(null);
    }, (state) => state.selection.cardIds.length === 2, 'L', plain('l')),
    action('relation.toolType', '设置连线类型', (_state, details) => {
      if (details.relationType) setRelationType(details.relationType);
    }),
    action('relation.type', '更改关系类型', (state, details) => {
      const id = details.edgeId ?? state.selection.edgeId;
      if (id) state.updateRelation(id, { type: details.relationType });
    }),
    action('relation.note', '编辑关系备注', (state, details) => {
      const id = details.edgeId ?? state.selection.edgeId;
      if (id) state.updateRelation(id, { note: details.value });
    }),
    action('relation.flip', '交换方向', (state, details) => {
      const id = details.edgeId ?? state.selection.edgeId;
      if (id) state.updateRelation(id, { flip: true });
    }, (state) => state.selection.kind === 'edge', '', undefined, true),
    action('group.select','选择整组',(state,{groupId})=>{
      if(!groupId)return;
      const belongs=(o:{group?:string|null})=>groupPath(state.project.groups,o.group).includes(groupId);
      state.selectDrawings((state.project.drawings??[]).filter(belongs).map(o=>o.id),
        state.project.cards.filter(c=>!c.archived&&!c.hidden&&belongs(c)).map(c=>c.id));
    }),
    action('group.create', '分组', (state) => state.groupCards(state.selection.cardIds), hasObjects, 'G / Ctrl/⌘ G',
      event=>!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='g'),
    action('group.ungroup', '解除分组', (state) => state.groupCards(state.selection.cardIds, true),
      (state) => state.selection.cardIds.some((id) => getLiveCard(state.project, id)?.group)||!!state.project.drawings?.some(d=>d.group&&state.selection.drawingIds?.includes(d.id)),
      'Ctrl/⌘ Shift G', (event) => isModifier(event) && event.shiftKey && event.key.toLowerCase() === 'g'),
    action('card.width', '调整卡宽', (state, details) => state.layoutCards(details.cardId ? [details.cardId] : state.selection.cardIds, { w: Number(details.value) })),
    action('card.lock', '锁定或解锁位置', state => state.layoutCards(state.selection.cardIds, { locked: !state.selection.cardIds.every(id => getLiveCard(state.project,id)?.locked) }), hasCards),
    action('group.assign', '移入分组', (state, details) => state.layoutCards(state.selection.cardIds, { group: details.groupId || null })),
    action('group.rename', '重命名分组', (state, details) => state.renameGroup(details.groupId ?? '', details.value ?? '')),
    ...(['front','back','up','down'] as const).map((order,i) => action('layer.'+order, ['置顶','置底','前移一层','后移一层'][i], state => state.orderCards(state.selection.cardIds,order), hasObjects)),
  action('layer.reorder', '调整图层顺序', (state, details) => {
    state.reorderCards(details.ids ?? state.selection.cardIds, details.beforeId ?? null);
  }),
  action('layer.lock', '切换图层锁定', (state, details) => {
    const card = details.cardId ? getLiveCard(state.project, details.cardId) : undefined;
    if (card) state.layoutCards([card.id], { locked: !card.locked });
  }),
  action('layer.hide', '显示或隐藏图层', (state, details) => {
    const card = details.cardId ? getLiveCard(state.project, details.cardId) : undefined;
    if (card) state.layoutCards([card.id], { hidden: !card.hidden });
  }),
    ...['左对齐','水平居中','右对齐','顶对齐','垂直居中','底对齐'].map((label,index)=>action('selection.align'+index,label,state=>{
      const items=frameItems(baseNodes,state.project.drawings);
      if(items.length<2)return;
      const all=bounds(items),fraction=(index%3)/2;
      state.moveCards(Object.fromEntries(items.map(item=>{
        const box=bounds([item]),raw=item.stored??item;
        return [item.id,index<3
          ? {x:raw.x+all.x-box.x+(all.w-box.w)*fraction,y:raw.y}
          : {x:raw.x,y:raw.y+all.y-box.y+(all.h-box.h)*fraction}];
      })));
    },state=>state.selection.cardIds.length+(state.selection.drawingIds?.length??0)>1,'',undefined,true)),
    action('view.back','返回上一视图',()=>{
      const prior=viewStack.at(-1);
      if(!prior)return;
      setViewStack(stack=>stack.slice(0,-1));
      void flow.setViewport(prior);
    },()=>viewStack.length>0,'',undefined,true),
    action('view.actual', '实际大小', () => { rememberView(); void flow.zoomTo(1); },undefined,'Shift 0',
      event=>event.shiftKey&&!isModifier(event)&&!event.altKey&&event.code==='Digit0'),
    action('view.guides', '切换参考线', () => setGuidesEnabled(!guidesEnabled)),
    action('view.fitAll', '适应画布', () => {
      fitObjects(false);
      setFocus(null);
    },
      fitCards, 'Shift 1', (event) => event.shiftKey && !isModifier(event) && !event.altKey && event.code === 'Digit1'),
    action('view.fitSelection', '缩放至选区', () => fitObjects(true),
      hasObjects, 'Shift 2', (event) => event.shiftKey && !isModifier(event) && !event.altKey && event.code === 'Digit2'),
    action('view.preset','设置缩放比例',(_state,{value})=>{
      const percent=Number(value);
      if([25,50,75,100,150,200,400].includes(percent)){rememberView();void flow.zoomTo(percent/100);}
    }),
    action('view.zoomIn', '放大', () => { void flow.zoomIn({ duration: 140 }); }, undefined, '+',
      (event) => !isModifier(event) && (event.key === '+' || event.key === '=')),
    action('view.zoomOut', '缩小', () => { void flow.zoomOut({ duration: 140 }); }, undefined, '-', plain('-')),
    action('view.focus', focus ? '退出聚焦' : '聚焦关联', (state) => {
      if (focus) { setFocus(null); if (previousView.current) void flow.setViewport(previousView.current); }
      else { previousView.current = flow.getViewport(); setFocus(state.selection.cardIds); }
    },
      (state) => Boolean(focus) || hasCards(state), 'F', plain('f')),
    action('projection.open', '转换表达', () => setPeek({ kind: 'projection' }),
      (state) => getProjectableCardIds(state.project, state.selection).length > 0, 'P', plain('p')),
    action('card.derive', '派生洞察', (state) => {
      const id = state.deriveFromSelection();
      if (id) { setFocus(null); setReveal(id); }
    }, (state) => getProjectableCardIds(state.project, state.selection).length > 0, 'D', plain('d')),
    action('card.quickRelated', '新建关联便签', (state) => {
      const id = state.addRelatedCard(state.selection.cardIds[0]);
      if (id) { setFocus(null); setReveal(id); setEditing(id); }
    }, singleCard, 'Ctrl/⌘ Enter', (event) => isModifier(event) && !event.shiftKey && !event.altKey && event.key === 'Enter'),
    action('card.duplicate', '创建独立副本', (state) => {
      state.duplicateCards(state.selection.cardIds,undefined,undefined,state.selection.drawingIds);
      setFocus(null);
    }, hasObjects, 'Ctrl/⌘ D', (event) => isModifier(event) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'd'),
    action('card.exportMarkdown', '导出选中为 Markdown', (state) => {
      exportMarkdown(state.selection.cardIds.flatMap((id) => {
        const card = getLiveCard(state.project, id);
        return card ? [card] : [];
      }));
    }, hasCards),
    action('canvas.exportMarkdown', '导出全部卡片为 Markdown', (state) => {
      exportMarkdown(state.project.cards.filter((card) => !card.archived));
    }),
    action('canvas.exportPng', '导出画布为 PNG', () => { void exportCanvasImage('png'); }),
    action('canvas.exportSvg', '导出画布为 SVG', () => { void exportCanvasImage('svg'); }),
    ...(['left','right','top','bottom','centerX','centerY','spaceX','spaceY'] as const).map((mode,i) => action('arrange.' + mode,
      ['左对齐','右对齐','顶对齐','底对齐','水平居中','垂直居中','横向等距','纵向等距'][i], state => {
        const cards = [...state.project.cards.filter(card=>state.selection.cardIds.includes(card.id)).map(card=>({...card,h:heights[card.id]??card.h})),
          ...(state.project.drawings??[]).filter(d=>state.selection.drawingIds?.includes(d.id)).map(d=>({...d,id:'drawing:'+d.id}))];
        const horizontal = ['left','right','centerX','spaceX'].includes(mode);
        const axis = horizontal ? 'x' : 'y', size = horizontal ? 'w' : 'h';
        cards.sort((a,b) => a[axis] - b[axis]);
        const start = cards[0][axis], end = Math.max(...cards.map(card => card[axis] + card[size]));
        const last = cards[cards.length-1];
        const gap = (last[axis]+last[size]-start-cards.reduce((n,c) => n+c[size],0))/(cards.length-1);
        let cursor = start;
        state.moveCards(Object.fromEntries(cards.map(card => {
          const pos = mode.startsWith('space') ? cursor : mode.startsWith('center') ? (start+end-card[size])/2 :
            mode === 'right' || mode === 'bottom' ? end-card[size] : start;
          cursor += gap + card[size];
          return [card.id, {x:card.x, y:card.y, [axis]:pos}];
        })));
      }, state => state.selection.cardIds.length+(state.selection.drawingIds?.length??0) >= (mode.startsWith('space') ? 3 : 2) && !state.project.cards.some(c => c.locked && state.selection.cardIds.includes(c.id)))),
    ...(['horizontal', 'vertical'] as const).map((axis) => action(`align.${axis}`,
      axis === 'horizontal' ? '水平对齐' : '垂直对齐', (state) => {
        const cards = state.selection.cardIds.map((id) => getLiveCard(state.project, id)).filter((card) => card !== null);
        if (!cards.length) return;
        const anchor = cards[0];
        state.moveCards(Object.fromEntries(cards.map((card) => [card.id, {
          x: axis === 'vertical' ? anchor.x : card.x, y: axis === 'horizontal' ? anchor.y : card.y
        }])));
      }, (state) => state.selection.cardIds.length >= 2, '', undefined, true)),
    action('selection.all', '全选画布卡片', (state) => {
      state.setSelectionCards(baseNodes.filter((node) => node.type === 'card').map((node) => node.id));
    }, fitCards, 'Ctrl/⌘ A', (event) => isModifier(event) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a'),
    action('selection.delete', '移除所选对象', (state) => {
      if (state.selection.kind==='drawings') ACTION_REGISTRY.execute('drawing.remove',state);
      else if (state.selection.edgeId) state.removeRelation(state.selection.edgeId);
      else ACTION_REGISTRY.execute('card.archive', state);
      setPeek(null);
    }, (state) => ['drawings','cards','edge'].includes(state.selection.kind), 'Delete / Backspace',
    (event) => event.key === 'Delete' || event.key === 'Backspace'),
    action('tool.select', '选择工具', () => { setTool('select'); focusCanvas(); }, undefined, 'V', plain('v')),
    action('tool.hand', '平移工具', () => { setTool('hand'); focusCanvas(); }, undefined, 'H', plain('h')),
    action('tool.spacePan', '按住临时平移', () => setSpacePan(true), undefined, 'Space',
      (event) => !isModifier(event) && !event.altKey && !event.shiftKey && event.code === 'Space', false),
    action('tool.endSpacePan', '停止临时平移', () => setSpacePan(false)),
    action('ui.contextMenu', '打开画布菜单', (state) => {
      const bounds = root.current?.getBoundingClientRect();
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const anchor = opener && root.current?.contains(opener) && opener !== root.current ? opener.getBoundingClientRect() : null;
      showMenu(anchor?.left ?? (bounds ? bounds.left + bounds.width / 2 : 0),
        anchor?.bottom ?? (bounds ? bounds.top + bounds.height / 2 : 0), {
          cardId: state.selection.kind === 'cards' ? state.selection.cardIds[0] : undefined,
          edgeId: state.selection.edgeId ?? undefined
        });
    }, undefined, 'Shift F10 / Menu', (event) => event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey), false),
    action('ui.escape', '逐层退出', (state, details) => {
      if (menu) closeMenu();
      else if (tool !== 'select') { setTool('select'); setConnectionStart(null); if (!editing) focusCanvas(); }
      else if (editing) ACTION_REGISTRY.execute('card.finishEdit', state, details);
      else if (peek) { setPeek(null); focusCanvas(); }
      else state.clearSelection();
    }, undefined, 'Esc', plain('escape'), false)
  ];
  useLayoutEffect(() => ACTION_REGISTRY.attachScope('canvas', actions));

  useEffect(() => {
    const pressed = new Set<string>();
    let delta = {x:0,y:0};
    const finish = () => {
      if (pressed.size) {
        const state = useCatenaStore.getState();
        const cards = state.project.cards.filter(c => state.selection.cardIds.includes(c.id) && !c.locked);
        ACTION_REGISTRY.execute('card.move', state, {positions:Object.fromEntries(cards.map(c => [c.id,{x:c.x+delta.x,y:c.y+delta.y}]))} as Command);
      }
      pressed.clear(); delta = {x:0,y:0};
    };
    const key = (ev: KeyboardEvent) => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(ev.key) || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey ||
        !root.current?.contains(document.activeElement) || isTextEditingElement(document.activeElement) || document.querySelector('dialog[open],.canvas-menu')) return;
      const ids = useCatenaStore.getState().selection.cardIds;
      if (!ids.length) return;
      ev.preventDefault();
      ev.stopPropagation();
      const step = ev.shiftKey ? 10 : 1;
      pressed.add(ev.key);
      delta.x += (Number(ev.key === 'ArrowRight') - Number(ev.key === 'ArrowLeft')) * step;
      delta.y += (Number(ev.key === 'ArrowDown') - Number(ev.key === 'ArrowUp')) * step;
      const dx = delta.x, dy = delta.y;
      setNodes(baseRef.current.map(node => node.type === 'card' && ids.includes(node.id) && !node.data.card.locked
        ? {...node,position:{x:node.position.x+dx,y:node.position.y+dy}} : node));
    };
    const release = (ev: KeyboardEvent) => { if (pressed.has(ev.key)) finish(); };
    const blur = () => { finish(); setSpacePan(false); };
    window.addEventListener('keydown',key,true);
    window.addEventListener('keyup',release);
    window.addEventListener('blur',blur);
    const onCopy = (event: ClipboardEvent) => {
      if (!event.clipboardData || isTextEditingElement(document.activeElement) || !root.current?.contains(document.activeElement) || document.querySelector('dialog[open]') || window.getSelection()?.toString()) return;
      if (ACTION_REGISTRY.execute('card.copySelection',useCatenaStore.getState()) && copied.current) {
        event.clipboardData.setData('application/x-catena-selection',copied.current.token);
        event.preventDefault();
      }
    };
    window.addEventListener('copy',onCopy);
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const active = document.activeElement;
      if (event.defaultPrevented || !event.clipboardData || document.querySelector('dialog[open]') ||
        isTextEditingElement(target) || isTextEditingElement(active) ||
        (target && target !== document.body && !root.current?.contains(target))) return;
      const { clipboardData } = event;
      const token=clipboardData.getData('application/x-catena-selection');
      if (token) {
        ACTION_REGISTRY.execute('card.pasteSelection',useCatenaStore.getState(),{value:token} as Command); event.preventDefault(); return;
      }
      const files = Array.from(clipboardData.files);
      if (!files.length) {
        for (const item of Array.from(clipboardData.items)) {
          const file = item.kind === 'file' ? item.getAsFile() : null;
          if (file) files.push(file);
        }
      }
      const plainText = clipboardData.getData('text/plain');
      const uri = clipboardData.getData('text/uri-list').split(/\r?\n/).find((line) => line && !line.startsWith('#'));
      const text = plainText || uri || '';
      if (!files.length && !text.trim()) return;
      if (ACTION_REGISTRY.execute('card.paste', useCatenaStore.getState(), { clipboard: { files, text } } as Command)) {
        event.preventDefault();
      }
    };
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('copy',onCopy); window.removeEventListener('paste', onPaste); window.removeEventListener('keydown',key,true); window.removeEventListener('keyup',release); window.removeEventListener('blur',blur); };
  }, []);

  useEffect(() => {
    const surface = root.current;
    if (!surface) return;
    const onPress = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      fixedAxis.current=null;
      pressRef.current = {view:flow.getViewport(),
        x: event.clientX,
        y: event.clientY,
        positions: new Map(baseRef.current.map((item) => [item.id, item.position]))
      };
    };
    surface.addEventListener('pointerdown', onPress, true);
    const track=(event:globalThis.MouseEvent)=>{
      const start=pressRef.current;
      fixedAxis.current=start && event.shiftKey
        ? Math.abs(event.clientX-start.x)>=Math.abs(event.clientY-start.y)?'y':'x'
        : null;
    };
    window.addEventListener('mousemove',track,true);
    window.addEventListener('mouseup',track,true);
    return () => {
      surface.removeEventListener('pointerdown',onPress,true);
      window.removeEventListener('mousemove',track,true);
      window.removeEventListener('mouseup',track,true);
    };
  }, []);

  useEffect(() => {
    if (focus && visible) void flow.fitView({ nodes: [...visible].map((id) => ({ id })), duration: 0, padding: 0.2, maxZoom: 1.1 });
  }, [focus, visible, flow]);

  useEffect(() => {
    if (!revealCard || !flow.viewportInitialized) return;
    const frame = requestAnimationFrame(() => {
      const { x, y, w: width, h: height } = revealCard;
      const surface = root.current;
      if (!surface || !width || !height) return;
      const zoom = Math.max(0.12, Math.min(1, (surface.clientWidth - 36) / width, (surface.clientHeight - 36) / height));
      void flow.setViewport({
        x: (surface.clientWidth - width * zoom) / 2 - x * zoom,
        y: (surface.clientHeight - height * zoom) / 2 - y * zoom,
        zoom
      });
      setReveal(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [flow, revealCard]);

  useLayoutEffect(() => {
    if (menu) menuElement.current?.focus({ preventScroll: true });
  }, [menu]);

  const run = (id: string, details: Command = {}) => {
    if (menu && id !== 'ui.escape') closeMenu();
    setMessage('');
    return ACTION_REGISTRY.execute(id, useCatenaStore.getState(), details);
  };

  const onNodesChange = (changes: NodeChange<CanvasNode>[]) => {
    /**
     * Position changes MUST be applied: React Flow is used in controlled mode, so
     * this update is what actually moves the card under the cursor. Dropping them
     * (an earlier attempt) made the card stand still until the drop.
     */
    const projected=changes.map(change=>change.type==='position' && change.dragging && change.position
      ? {...change,position:constrain(change.id,change.position)} : change);
    setNodes((current) => applyNodeChanges(projected, current));
    const sizes = changes.flatMap(change => change.type === 'dimensions' && change.dimensions && !change.id.startsWith('group:') && !change.id.startsWith('drawing:')
      ? [[change.id,change.dimensions.height] as const] : []);
    if (sizes.length) setHeights(previous => sizes.some(([id,h])=>previous[id]!==h)
      ? {...previous,...Object.fromEntries(sizes)} : previous);
    const selections = changes.filter((change) => change.type === 'select');
    if (!selections.length) return;
    const state = useCatenaStore.getState();
    const drawings=new Set(state.selection.drawingIds);
    const ids = new Set(state.selection.cardIds);
    for (const change of selections) {
      if (change.type !== 'select') continue;
      const shape=change.id.startsWith('drawing:');
      const set=shape?drawings:ids;
      const id=shape?change.id.slice(8):change.id;
      if (change.selected) set.add(id);
      else set.delete(id);
    }
    if(drawings.size || ids.size)state.selectDrawings([...drawings],[...ids]);
    else if (['cards','mixed','drawings'].includes(state.selection.kind)) state.clearSelection();
  };

  const onEdgesChange = (changes: EdgeChange<CanvasEdge>[]) => {
    // React Flow includes incident edges in a box selection. Catena keeps a card-only selection.
    if (flowStore.getState().userSelectionRect) return;
    const state = useCatenaStore.getState();
    const selected = changes.find((change) => change.type === 'select' && change.selected);
    if (selected?.type === 'select') {
      setPeek(null);
      state.setSelectionEdge(selected.id);
    } else if (changes.some((change) => change.type === 'select' && change.id === state.selection.edgeId)) {
      state.clearSelection();
    }
  };

  /** Alignment is applied once, on release: snapping mid-drag fights React Flow's
   *  pointer maths and shows up as a one-frame hop. */
  const snapToGuides = (node: CanvasNode, moved: CanvasNode[]): XYPosition => {
    if (!guidesEnabled) return node.position;
    const dragged = new Set(moved.map((item) => item.id));
    const others = baseRef.current.filter((item) => item.type !== 'group' && !dragged.has(item.id) && !item.parentId);
    const result = computeGuides(node, others, 6 / Math.max(viewport.zoom, 0.2));
    return { x: result.snapX ?? node.position.x, y: result.snapY ?? node.position.y };
  };

  const captureAt = (text: string, files: File[]) => {
    const rect = root.current?.getBoundingClientRect();
    const pos = flow.screenToFlowPosition({
      x: (rect?.left ?? 0) + (rect?.width ?? 640) / 2 - 120,
      y: (rect?.top ?? 0) + (rect?.height ?? 480) * 0.38
    });
    run('card.paste', { clipboard: { text, files }, pos });
  };

  const startDrag = (event: unknown, live: CanvasNode[] = []) => {    draggingRef.current = true;
    const pointer = pointerOf(event);
    const positions = new Map(baseRef.current.map((item) => [item.id, item.position]));
    // React Flow reports the drag start after its activation distance, so the
    // live positions are already a few pixels in. Anchor to those, not to the
    // pre-drag snapshot, or the card lands short of the cursor.
    for (const item of live) positions.set(item.id, item.position);
    dragOrigin.current = pointer ? { ...pointer,view:flow.getViewport(), positions } : null;
  };

  const commitDrag = (moved: CanvasNode[], pointer: { x: number; y: number } | null) => {
    const origin = pressRef.current ?? dragOrigin.current;
    dragOrigin.current = null;
    const delta = origin && pointer
      ? {
        x: (pointer.x - origin.x - (flow.getViewport().x-origin.view.x)) / Math.max(viewport.zoom, 0.01),
        y: (pointer.y - origin.y - (flow.getViewport().y-origin.view.y)) / Math.max(viewport.zoom, 0.01)
      }
      : null;
    const next: Record<string, XYPosition> = {};
    const base = new Map(baseRef.current.map((item) => [item.id, item]));
    const single = moved.length === 1;
    for (const raw of moved) {
      const item={...raw,position:constrain(raw.id,raw.position)};
      if (item.type === 'group') {
        const initial = base.get(item.id)?.position;
        if (!initial) continue;
        for (const card of project.cards.filter((card) => 'group:'+groupPath(project.groups,card.group).at(-1) === item.id)) {
          next[card.id] = { x: card.x + item.position.x - initial.x, y: card.y + item.position.y - initial.y };
        }
        for(const d of project.drawings??[]) if('group:'+groupPath(project.groups,d.group).at(-1)===item.id)
          next['drawing:'+d.id]={x:d.x+item.position.x-initial.x,y:d.y+item.position.y-initial.y};
      } else if (!item.parentId && delta && origin?.positions.has(item.id)) {
        const start = origin.positions.get(item.id)!;
        const absolute = constrain(item.id,{ x: start.x + delta.x, y: start.y + delta.y });
        next[item.id] = constrain(item.id,single ? snapToGuides({ ...item, position: absolute }, moved) : absolute);
      } else {
        const parent = item.parentId ? base.get(item.parentId)?.position : undefined;
        next[item.id] = { x: item.position.x + (parent?.x ?? 0), y: item.position.y + (parent?.y ?? 0) };
      }
    }
    pressRef.current=null;
    fixedAxis.current=null;
    draggingRef.current = false;
    applyGuides({ vx: null, hy: null, snapX: null, snapY: null });
    const drawings=(project.drawings??[]).filter(d=>next['drawing:'+d.id]).map(d=>({...d,...next['drawing:'+d.id]}));
    if(drawings.length && drawings.length===Object.keys(next).length) ACTION_REGISTRY.execute('drawing.edit',useCatenaStore.getState(),{items:drawings} as Command);
    else run('card.move', { positions: next, groupId:dropGroup ?? undefined });
    setDropGroup(null);
  };

  const onNodeDrag: OnNodeDrag<CanvasNode> = (event, node) => {
    const pointer = pointerOf(event);
    if (node.type === 'card' && pointer && 'altKey' in event && event.altKey) {
      const pos = flow.screenToFlowPosition(pointer);
      const target = baseRef.current.find(item=>item.type==='group' && item.id!==node.parentId &&
        pos.x>=item.position.x && pos.y>=item.position.y &&
        pos.x<=item.position.x+Number(item.style?.width) && pos.y<=item.position.y+Number(item.style?.height));
      setDropGroup(target?.id.slice(6) ?? null);
    } else setDropGroup(null);
    if (selection.cardIds.length+(selection.drawingIds?.length??0)>1 || !guidesEnabled || node.type === 'group' || node.parentId) {
      applyGuides({ vx: null, hy: null, snapX: null, snapY: null });
      return;
    }
    const others = nodes.filter((item) => item.type !== 'group' && item.id !== node.id && !item.parentId && !item.selected);
    const guides=computeGuides({...node,position:constrain(node.id,node.position)}, others, 6 / Math.max(viewport.zoom, 0.2));
    if(fixedAxis.current==='x') applyGuides({...guides,spacing:guides.spacing?.axis==='x'?undefined:guides.spacing,vx:null,snapX:null});
    else if(fixedAxis.current==='y') applyGuides({...guides,spacing:guides.spacing?.axis==='y'?undefined:guides.spacing,hy:null,snapY:null});
    else applyGuides(guides);
  };

  function showMenu(clientX: number, clientY: number, target: Partial<Menu>) {
    const bounds = root.current?.getBoundingClientRect();
    menuOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // The card menu is tall; keep the whole panel inside the canvas, not the page.
    const width = 220;
    const height = Math.min(620, (bounds?.height ?? 620) - 16);
    const left = clientX - (bounds?.left ?? 0);
    const top = clientY - (bounds?.top ?? 0);
    setMenu({
      x: Math.max(8, Math.min(left, (bounds?.width ?? 620) - width - 8)),
      y: Math.max(8, Math.min(top, (bounds?.height ?? 620) - height - 8)),
      ...target
    });
  }

  function openMenu(event: MouseEvent | globalThis.MouseEvent, target: Partial<Menu> = {}) {
    event.preventDefault();
    showMenu(event.clientX, event.clientY, target);
  }

  const onNodeMenu: NodeMouseHandler<CanvasNode> = (event, node) => {
    if (node.type === 'group' || isTextEditingElement(event.target instanceof Element ? event.target : null)) return;
    const state = useCatenaStore.getState();
    if (!state.selection.cardIds.includes(node.id)) state.setSelectionCards([node.id]);
    openMenu(event, { cardId: node.id });
  };

  const button = (id: string, details: Command = {}) => {
    const definition = actions.find((item) => item.id === id) ?? ACTION_REGISTRY.get(id)!;
    return <button key={id} data-testid={id === 'note.new' && !details.pos ? 'canvas-create-note' : undefined}
      disabled={!definition.available(useCatenaStore.getState(), details)}
      title={definition.shortcut || undefined} onClick={() => run(id, details)}>{definition.label}</button>;
  };

  const iconButton = (id: string, details: Command = {}) => {
    const definition = actions.find((item) => item.id === id) ?? ACTION_REGISTRY.get(id)!;
    return <button key={id} data-icon-only="true" aria-label={definition.label}
      title={definition.shortcut ? `${definition.label} · ${definition.shortcut}` : definition.label}
      data-testid={id === 'note.new' && !details.pos ? 'canvas-create-note' : undefined}
      disabled={!definition.available(useCatenaStore.getState(), details)}
      onClick={() => run(id, details)}>{TOOLBAR_ICONS[id]}</button>;
  };

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let pinch: { distance: number; zoom: number; world: { x: number; y: number } } | null = null;
    let gestureZoom = 0;
    const midpoint = (touches: TouchList) => ({
      x: (touches[0].clientX + touches[1].clientX) / 2,
      y: (touches[0].clientY + touches[1].clientY) / 2
    });
    const distance = (touches: TouchList) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) { pinch = null; return; }
      event.preventDefault();
      const center = midpoint(event.touches);
      pinch = { distance: Math.max(1, distance(event.touches)), zoom: flow.getZoom(), world: flow.screenToFlowPosition(center) };
    };
    const move = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const center = midpoint(event.touches);
      const zoom = Math.max(0.12, Math.min(4, pinch.zoom * distance(event.touches) / pinch.distance));
      flow.setViewport({ x: center.x - pinch.world.x * zoom, y: center.y - pinch.world.y * zoom, zoom });
    };
    const end = () => { pinch = null; };
    const gestureStart = (event: Event) => { event.preventDefault(); gestureZoom = flow.getZoom(); };
    const gestureChange = (event: Event) => {
      const scale = (event as unknown as { scale?: number }).scale ?? 1;
      if (!gestureZoom) return;
      event.preventDefault();
      flow.zoomTo(Math.max(0.12, Math.min(4, gestureZoom * scale)), { duration: 0 });
    };
    const wheelZoom = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const zoom = Math.max(0.12, Math.min(4, flow.getZoom() * Math.exp(-event.deltaY * 0.002)));
      const world = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      flow.setViewport({
        x: event.clientX - rect.left - world.x * zoom,
        y: event.clientY - rect.top - world.y * zoom,
        zoom
      });
    };
    element.addEventListener('touchstart', start, { passive: false });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    element.addEventListener('gesturestart', gestureStart as EventListener, { passive: false });
    element.addEventListener('gesturechange', gestureChange as EventListener, { passive: false });
    element.addEventListener('wheel', wheelZoom, { passive: false });
    return () => {
      element.removeEventListener('touchstart', start);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
      element.removeEventListener('gesturestart', gestureStart as EventListener);
      element.removeEventListener('gesturechange', gestureChange as EventListener);
      element.removeEventListener('wheel', wheelZoom);
    };
  }, [flow]);

  return <CanvasCommands.Provider value={run}>
    <main className={'canvas-workspace'+(selection.cardIds.length+(selection.drawingIds?.length??0)>0?' has-selection':'')}>
      <LeftSidebar run={run} />
      <div className="canvas-column">
      <CanvasChainBar project={project} run={run} />
      <div className={`canvas-surface tool-${tool}${spacePan ? ' is-space-panning' : ''}`} ref={root} data-perf={lowPerf ? 'low' : undefined}
        data-tone={darkCanvas ? 'dark' : 'light'}
        style={{'--canvas-zoom':viewport.zoom, '--canvas': canvasColor} as React.CSSProperties}
        onPointerMove={event=>{pointer.current={x:event.clientX,y:event.clientY};}} onPointerLeave={()=>{pointer.current=null;}}
        tabIndex={0} aria-label="空间画布" data-testid="canvas-surface" data-workspace-focus onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(CARD_KIND_MIME) && !event.dataTransfer.types.some(t=>['Files','text/plain','text/uri-list'].includes(t))) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }} onDrop={(event) => {
        const svg=Array.from(event.dataTransfer.files).find(file=>file.name.toLowerCase().endsWith('.svg'));
        if(svg){event.preventDefault();void studio.importFile(svg,flow.screenToFlowPosition({x:event.clientX,y:event.clientY}));return;}
        const kind = event.dataTransfer.getData(CARD_KIND_MIME);
        if (!Object.hasOwn(CARD_KINDS, kind)) {
          if(event.target instanceof Element&&isTextEditingElement(event.target))return;
          const text=event.dataTransfer.getData('text/plain')||event.dataTransfer.getData('text/uri-list');
          const files=Array.from(event.dataTransfer.files);
          if(!text&&!files.length)return;
          event.preventDefault();
          run('card.paste',{clipboard:{text,files},pos:flow.screenToFlowPosition({x:event.clientX,y:event.clientY})});
          return;
        }
        event.preventDefault();
        run('note.new', { cardKind: kind as keyof typeof CARD_KINDS,
          pos: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }) });
      }} onDoubleClick={(event) => {
        if ((event.target as HTMLElement).classList.contains('react-flow__pane')) {
          run('note.new', { pos: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }) });
        }
      }}>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={canvasNodeTypes} edgeTypes={edgeTypes}
          defaultViewport={savedView} panOnScroll zoomOnScroll={false} zoomOnPinch={false}
          onMoveEnd={(_, view) => { if (!focus) try { localStorage.setItem('catena.viewport.' + project.id, JSON.stringify(view)); } catch { /* Optional preference */ } }}
          fitView={fitOnMount} fitViewOptions={{ padding: 0.18, maxZoom: 1 }} minZoom={0.12} maxZoom={4}
          autoPanOnNodeDrag autoPanOnSelection autoPanSpeed={10} elevateNodesOnSelect={false} zoomOnDoubleClick={false} selectionKeyCode={null} multiSelectionKeyCode="Shift"
          selectionMode={SelectionMode.Partial} deleteKeyCode={null}
          selectionOnDrag={tool==='select'&&!spacePan}
          panActivationKeyCode={null} panOnDrag={tool==='hand'||spacePan?true:[1]}
          nodesDraggable={!spacePan && tool === 'select'}
          nodesConnectable={!spacePan && tool !== 'hand'}
          elementsSelectable={!spacePan && tool !== 'hand'}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStart={(event, _node, dragged) => startDrag(event, dragged)}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={(event, node, moved) => commitDrag(moved.length ? moved : [node], pointerOf(event))}
          onSelectionDragStart={(event, dragged) => startDrag(event, dragged)}
          onSelectionDragStop={(event, moved) => commitDrag(moved, pointerOf(event))}
          onReconnect={(edge,connection)=>run('relation.reconnect',{edgeId:edge.id,connection})}
          onConnect={(connection) => run('relation.connect', { connection })}
          onNodeClick={(_event, node) => { if (tool === 'connect' && node.type === 'card') run('relation.pickEndpoint', { cardId: node.id }); }}
          onPaneClick={() => {
        setMenu(null);
        setPeek(null);
        // Figma habit: clicking the empty canvas clears the selection; Esc is
        // still the explicit "step back" for menus and overlays.
        const state = useCatenaStore.getState();
        if (state.selection.kind !== 'none') state.clearSelection();
      }}
          onPaneContextMenu={(event) => openMenu(event)}
          onNodeContextMenu={onNodeMenu}
          onEdgeContextMenu={(event, item) => {
            setPeek(null);
            useCatenaStore.getState().setSelectionEdge(item.id);
            openMenu(event, { edgeId: item.id });
          }}>
          {canvasSettings.grid !== 'none' && <Background
          variant={canvasSettings.grid === 'grid' ? BackgroundVariant.Lines : BackgroundVariant.Dots}
          gap={canvasSettings.density} color={gridColor} size={canvasSettings.grid === 'grid' ? 1 : 1.1} />}
        </ReactFlow>
        {studio.layer}
        {!editing && (selection.cardIds.length+(selection.drawingIds?.length??0)>1) &&
          <SelectionFrame items={frameItems(nodes,project.drawings)} view={viewport}
            disabled={project.cards.some(c=>c.locked&&selection.cardIds.includes(c.id))||
              !!project.drawings?.some(d=>d.source&&selection.drawingIds?.includes(d.id))}
            apply={boxes=>run('selection.scale',{boxes})}/>}
        {dropGroup && <div className="canvas-notice" role="status">松手移入「{project.groups.find(group=>group.id===dropGroup)?.title}」</div>}
        {guides.spacing&&<output className="canvas-gap" style={{left:guides.spacing.x*viewport.zoom+viewport.x,top:guides.spacing.y*viewport.zoom+viewport.y}}>
          {guides.spacing.axis==='x'?'↔':'↕'} 等距 {Math.round(guides.spacing.gap*10)/10} px
        </output>}
        {guides.vx !== null && <div className="canvas-guide canvas-guide-v" aria-hidden="true"
          style={{ left: guides.vx * viewport.zoom + viewport.x }} />}
        {guides.hy !== null && <div className="canvas-guide canvas-guide-h" aria-hidden="true"
          style={{ top: guides.hy * viewport.zoom + viewport.y }} />}
        <div className="canvas-toolbar" aria-label="画布工具">
          {studio.toolbar}
          {returnBlockId && <button onClick={()=>run('report.openBlock',{blockId:returnBlockId})}>返回表达块</button>}
          {iconButton('note.new')}
          <span className="canvas-tool-divider" aria-hidden="true" />
          <label>连线 <select aria-label="新建连线类型" data-testid="canvas-relation-type" value={relationType} onChange={(event) =>
            run('relation.toolType', { relationType: event.target.value as RelationType })}>
            {Object.entries(RELATION_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <span className="canvas-tool-divider" aria-hidden="true" />
          {iconButton('history.undo')}{iconButton('history.redo')}
          <span className="canvas-tool-divider" aria-hidden="true" />
          <button aria-label="实际大小" title="恢复 100%" onClick={() => run('view.actual')}>{Math.round(viewport.zoom * 100)}%</button><select className="zoom-presets" aria-label="缩放选项" value="" onChange={event=>{
            const value=event.target.value;
            if(value==='back')run('view.back');
            else if(value==='all'||value==='selection')run(value==='all'?'view.fitAll':'view.fitSelection');
            else run('view.preset',{value});
            focusCanvas();
          }}>
            <option value="" disabled>▾</option>
            <option value="back" disabled={!viewStack.length}>返回上一视图</option>
            <option value="all">适应画布　⇧1</option>
            <option value="selection" disabled={!selection.cardIds.length&&!selection.drawingIds?.length}>缩放至选区　⇧2</option>
            {[25,50,75,100,150,200,400].map(n=><option value={n} key={n}>{n}%</option>)}
          </select>{iconButton('view.zoomOut')}{iconButton('view.zoomIn')}{iconButton('view.fitAll')}
        </div>
        {selection.kind === 'cards' && !editing && <div className="canvas-context-toolbar" ref={contextual} aria-label="选区操作">
          <span>已选 {selection.cardIds.length} 张</span>
          {button('card.edit')}{button('projection.open')}{button('group.create')}{button('group.ungroup')}{button('view.fitSelection')}{button('view.focus')}
        </div>}
        {focus && selection.kind !== 'cards' && <div className="canvas-context-toolbar">{button('view.focus')}</div>}
        {!project.drawings?.length && !project.cards.some((card) => !card.archived) && <section className="canvas-empty-state" aria-label="空白画布">
          <p className="canvas-empty-folio">№ 001 · 空白画布</p>
          <h1>从一条材料开始</h1>
          <p>十分钟做出第一份可发布的成果。三步：</p>
          <ol className="canvas-onboarding">
            <li><span>01</span><div><b>捕获</b><p>粘贴文字或链接、拖入文件，或直接写一句。</p></div></li>
            <li><span>02</span><div><b>加入章节</b><p>选中卡片 → 转换表达 → 加入章节。</p></div></li>
            <li><span>03</span><div><b>冻结发布</b><p>预览与发布 → 勾选 → 确认并冻结。</p></div></li>
          </ol>
          <div>
            <input hidden multiple type="file" ref={fileInput} onChange={event=>{run('card.paste',{clipboard:{files:Array.from(event.target.files ?? []),text:''}});event.target.value='';}}/>
            {button('capture.focus')}
            {button('capture.file')}
            <button onClick={() => run('note.new')}>新建第一张卡片</button>
            <button disabled={useCatenaStore.getState().switchingProject}
              onClick={() => run('files.create', { projectKind: 'demo', onFileResult: (text, error) => {
                if (error) setPasteError(text);
              } })}>打开示例项目</button>
          </div>
        </section>}
        {scaleBox && (() => {
          const rect = scaleRect ?? screenBox(scaleBox);
          return <div className="canvas-scale-box" aria-hidden="true"
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>
            {['nw', 'ne', 'sw', 'se'].map((corner) => <div key={corner}
              className={`canvas-scale-handle is-${corner}`} data-testid={`scale-handle-${corner}`}
              onPointerDown={(event) => startScale(corner, event)}
              onPointerMove={moveScale}
              onPointerUp={endScale}
              onPointerCancel={endScale} />)}
          </div>;
        })()}
        {!editing && tool !== 'connect' && <CaptureComposer
          onCapture={(text) => captureAt(text, [])}
          onFiles={(files) => captureAt('', files)} />}
        {tool === 'connect' || tool === 'hand' || spacePan
          ? <div className="canvas-hint">{tool === 'connect' ? (connectionStart ? '选择连线终点 · Esc 退出' : '选择连线起点 · Esc 退出') : '拖动平移画布'}</div>
          : null}
        {pasteError ? <div className="canvas-notice" role="alert">{pasteError}</div> :
          (message || toastMessage) && <div className="canvas-notice" role="status">{message || toastMessage}</div>}
        {menu && <div className="canvas-menu" ref={menuElement} tabIndex={-1} role="group"
          style={{ left: menu.x, top: menu.y }} aria-label="画布右键菜单" onKeyDown={(event) => {
            const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
            if (!keys.includes(event.key)) return;
            event.preventDefault();
            const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
            if (!items.length) return;
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
              event.key === 'ArrowDown' ? (index + 1) % items.length : (index <= 0 ? items.length - 1 : index - 1);
            items[next].focus();
          }}>
          {menu.cardId ? <>
            <div className="canvas-menu-label">编辑</div>
            {button('card.edit', { cardId: menu.cardId })}{button('card.trace', { cardId: menu.cardId })}
            {button('card.used', { cardId: menu.cardId })}
            <div className="canvas-menu-label">组织</div>
            {button('group.create')}{button('group.ungroup')}
            {button('card.duplicate')}{button('card.copySelection')}{button('card.copyText')}{button('card.pasteSelection')}
            <div className="canvas-menu-label">层级</div>
            <div className="canvas-menu-grid">
              {['layer.front', 'layer.up', 'layer.down', 'layer.back'].map((id) => button(id))}
            </div>
            <div className="canvas-menu-label">对齐</div>
            <div className="canvas-menu-grid">
              {[...Array.from({ length: 6 }, (_, index) => 'selection.align' + index), 'arrange.spaceX', 'arrange.spaceY'].map((id) => button(id))}
            </div>
            <div className="canvas-menu-label">状态</div>
            {button('card.lock')}{button('card.togglePrivate')}
            <div className="canvas-menu-label">导出</div>
            {button('card.exportMarkdown')}
            <div className="canvas-menu-label">危险</div>
            {button('card.archive')}{button('selection.delete')}
          </> : menu.edgeId ? <>
            <div className="canvas-menu-label">关系</div>
            {button('relation.flip')}{button('selection.delete')}
          </> : <>
            <div className="canvas-menu-label">画布</div>
            {button('note.new', { pos: flow.screenToFlowPosition({
              x: menu.x + (root.current?.getBoundingClientRect().left ?? 0),
              y: menu.y + (root.current?.getBoundingClientRect().top ?? 0)
            }) })}{button('card.pasteSelection')}{button('selection.all')}
            <div className="canvas-menu-label">视图</div>
            {button('view.fitAll')}{button('view.fitSelection')}{button('view.guides')}
            <div className="canvas-menu-label">导出</div>
            {button('canvas.exportMarkdown')}{button('canvas.exportPng')}{button('canvas.exportSvg')}
          </>}
        </div>}
      </div>
      </div>
      {selection.kind==='mixed'?<aside className="canvas-inspector catena-right-inspector" aria-label="混合选区"><h2>选区布局</h2><p>{selection.cardIds.length} 张卡片 · {selection.drawingIds?.length} 个图形</p><div className="selection-layout">{['group.create','group.ungroup',...Array.from({length:6},(_,i)=>'selection.align'+i),'arrange.spaceX','arrange.spaceY','layer.front','layer.up','layer.down','layer.back'].map(id=>button(id))}</div><ProjectionPanel project={project} cardIds={selection.cardIds} drawingIds={selection.drawingIds} run={run}/></aside>:studio.inspector || <RightInspector run={run} peek={peek} />}
    </main>
  </CanvasCommands.Provider>;
}

export function CatenaCanvas() {
  return <ReactFlowProvider><CanvasSurface /></ReactFlowProvider>;
}
