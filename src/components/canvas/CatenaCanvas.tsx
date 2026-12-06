import {
  applyNodeChanges, Background, MarkerType, ReactFlow, ReactFlowProvider, SelectionMode, useReactFlow, useStoreApi,
  useViewport,
  type Connection, type EdgeChange, type Node, type NodeChange, type NodeMouseHandler, type OnNodeDrag, type XYPosition
} from '@xyflow/react';
import {
  useEffect, useLayoutEffect, useMemo, useRef, useState,
  type MouseEvent, type ReactNode
} from 'react';
import { Maximize2, Minus, Plus, Redo2, StickyNote, Undo2 } from 'lucide-react';
import { isModifier, isTextEditingElement, type ActionDefinition } from '../../engines/actions';
import { getRelatedCardIds, hasDriftedOrigins } from '../../engines/relations';
import { getProjectableCardIds } from '../../engines/selection';
import { LeftSidebar } from '../sidebar/LeftSidebar';
import { RightInspector, type InspectorPeek } from '../inspector/RightInspector';
import { ACTION_REGISTRY, CARD_KIND_MIME, workspaceActions, type WorkspaceCommand } from '../workspace/workspaceActions';
import { useCatenaStore } from '../../store/useCatenaStore';
import { CARD_KINDS, getLiveCard, RELATION_LABELS, type Project, type RelationType } from '../../types/schema';
import { CanvasCommands, CatenaCardNode, type CardNode } from './CatenaCardNode';
import { SemanticEdge, RELATION_COLORS, type CanvasEdge } from './SemanticEdge';
import { computeGuides, type GuideResult } from './alignment';
import '@xyflow/react/dist/style.css';
import './canvas.css';

type GroupNode = Node<{ label: string }, 'group'>;
type CanvasNode = CardNode | GroupNode;
type Command = WorkspaceCommand & {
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

function makeNodes(project: Project, editing: string | null, visible: Set<string> | null): CanvasNode[] {
  const cards = project.cards.filter((card) => !card.archived && (!visible || visible.has(card.id)));
  const groups: GroupNode[] = [];
  const parents = new Map<string, GroupNode>();
  for (const group of project.groups) {
    const members = cards.filter((card) => card.group === group.id);
    if (!members.length) continue;
    const x = Math.min(...members.map((card) => card.x)) - 20;
    const y = Math.min(...members.map((card) => card.y)) - 35;
    const width = Math.max(...members.map((card) => card.x + card.w)) - x + 20;
    const height = Math.max(...members.map((card) => card.y + card.h)) - y + 20;
    const node: GroupNode = {
      id: `group:${group.id}`, type: 'group', data: { label: group.title }, selectable: false, zIndex: 2,
      position: { x, y }, className: 'canvas-group', style: { width, height },
      ariaLabel: group.title, dragHandle: '.canvas-group-label'
    };
    groups.push(node);
    parents.set(group.id, node);
  }
  return [...groups, ...cards.map((card): CardNode => {
    const parent = card.group ? parents.get(card.group) : undefined;
    return {
      id: card.id, type: 'card', data: { card, editing: editing === card.id, drifted: hasDriftedOrigins(project, card.id) },
      parentId: parent?.id, position: { x: card.x - (parent?.position.x ?? 0), y: card.y - (parent?.position.y ?? 0) },
      draggable: editing === card.id ? false : undefined,
      style: { width: card.w, height: Math.max(card.h, editing === card.id ? 165 : 76) }
    };
  })];
}

function CanvasGroup({ data }: { data: GroupNode['data'] }) {
  return <div className="canvas-group-label">{data.label}</div>;
}

const canvasNodeTypes = { ...nodeTypes, group: CanvasGroup };

function CanvasSurface() {
  const { project, selection, toastMessage } = useCatenaStore();
  const flow = useReactFlow<CanvasNode, CanvasEdge>();
  const flowStore = useStoreApi<CanvasNode, CanvasEdge>();
  const viewport = useViewport();
  const [guides, setGuides] = useState<GuideResult>({ vx: null, hy: null, snapX: null, snapY: null });
  const guideRef = useRef<GuideResult>({ vx: null, hy: null, snapX: null, snapY: null });
  /**
   * Re-rendering the canvas on every pointer frame fights React Flow's own drag
   * baseline and makes the card fall behind the cursor. Guides only move when the
   * matched alignment changes, so only then is a render worth it.
   */
  const applyGuides = (next: GuideResult) => {
    const prev = guideRef.current;
    if (prev.vx === next.vx && prev.hy === next.hy) return;
    guideRef.current = next;
    setGuides(next);
  };
  const root = useRef<HTMLDivElement>(null);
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
  const fitOnMount = useRef(reveal === null).current;
  const revealCard = reveal ? getLiveCard(project, reveal) : null;
  const [relationType, setRelationType] = useState<RelationType>('related_to');
  const visible = useMemo(() => focus ? new Set([...focus, ...getRelatedCardIds(project, focus)]) : null, [project, focus]);
  const baseNodes = useMemo(() => makeNodes(project, editing, visible), [project, editing, visible]);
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
  /**
   * The rendered node trails the pointer by one React commit, so the last pointer
   * delta never reaches `node.position`. Recording the pointer and the positions
   * at drag start lets the drop land exactly where the cursor was released.
   */
  const dragOrigin = useRef<{ x: number; y: number; positions: Map<string, XYPosition> } | null>(null);
  /** Captured at pointer down, before React Flow's drag activation distance. */
  const pressRef = useRef<{ x: number; y: number; positions: Map<string, XYPosition> } | null>(null);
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
  const singleCard = (state: State) => state.selection.cardIds.length === 1;
  const fitCards = () => Boolean(baseNodes.length);
  const plain = (key: string, shift = false) => (event: KeyboardEvent) =>
    !isModifier(event) && !event.altKey && event.shiftKey === shift && event.key.toLowerCase() === key;
  const fit = (ids?: string[]) => {
    void flow.fitView({ nodes: ids?.map((id) => ({ id })), padding: 0.2, duration: 220, maxZoom: 1.1 });
  };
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
      if (details.positions) state.moveCards(details.positions);
    }),
    action('card.paste', '粘贴捕获', (state, { clipboard }) => {
      if (!clipboard) return;
      setPasteError('');
      setMessage('');
      const bounds = root.current?.getBoundingClientRect();
      if (!bounds) return;
      const center = flow.screenToFlowPosition({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
      const position = { x: center.x - 125, y: center.y - 86 };
      const columns = clipboard.files.length > 1 ? 2 : 1;
      const rows = Math.ceil(Math.max(1, clipboard.files.length) / columns);
      while (state.project.cards.some((card) => !card.archived &&
        card.x < position.x + 274 * columns - 24 && card.x + card.w > position.x &&
        card.y < position.y + 196 * rows - 24 && card.y + card.h > position.y)) position.y += 196;
      void state.captureClipboard(clipboard, position).then((ids) => {
        if (!ids.length || useCatenaStore.getState().project.id !== state.project.id) return;
        setFocus(null);
        setReveal(ids[0]);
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
    action('group.create', '分组', (state) => state.groupCards(state.selection.cardIds), hasCards, 'G', plain('g')),
    action('group.ungroup', '解除分组', (state) => state.groupCards(state.selection.cardIds, true),
      (state) => state.selection.cardIds.some((id) => getLiveCard(state.project, id)?.group),
      'Ctrl/⌘ Shift G', (event) => isModifier(event) && event.shiftKey && event.key.toLowerCase() === 'g'),
    action('view.fitAll', '适应画布', () => { setFocus(null); requestAnimationFrame(() => fit()); },
      fitCards, 'Shift 1', (event) => event.shiftKey && !isModifier(event) && !event.altKey && event.code === 'Digit1'),
    action('view.fitSelection', '缩放至选区', (state) => fit(state.selection.cardIds),
      hasCards, 'Shift 2', (event) => event.shiftKey && !isModifier(event) && !event.altKey && event.code === 'Digit2'),
    action('view.zoomIn', '放大', () => { void flow.zoomIn({ duration: 140 }); }, undefined, '+',
      (event) => !isModifier(event) && (event.key === '+' || event.key === '=')),
    action('view.zoomOut', '缩小', () => { void flow.zoomOut({ duration: 140 }); }, undefined, '-', plain('-')),
    action('view.focus', focus ? '退出聚焦' : '聚焦关联', (state) => setFocus(focus ? null : state.selection.cardIds),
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
      if (state.duplicateCards(state.selection.cardIds).length) setFocus(null);
    }, hasCards, 'Ctrl/⌘ D', (event) => isModifier(event) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'd'),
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
      if (state.selection.edgeId) state.removeRelation(state.selection.edgeId);
      else ACTION_REGISTRY.execute('card.archive', state);
      setPeek(null);
    }, (state) => state.selection.kind === 'cards' || state.selection.kind === 'edge', 'Delete / Backspace',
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
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const active = document.activeElement;
      if (event.defaultPrevented || !event.clipboardData || document.querySelector('dialog[open]') ||
        isTextEditingElement(target) || isTextEditingElement(active) ||
        (target && target !== document.body && !root.current?.contains(target))) return;
      const { clipboardData } = event;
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
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  useEffect(() => {
    const surface = root.current;
    if (!surface) return;
    const onPress = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      pressRef.current = {
        x: event.clientX,
        y: event.clientY,
        positions: new Map(baseRef.current.map((item) => [item.id, item.position]))
      };
    };
    surface.addEventListener('pointerdown', onPress, true);
    return () => surface.removeEventListener('pointerdown', onPress, true);
  }, []);

  useEffect(() => {
    if (focus && visible) void flow.fitView({ nodes: [...visible].map((id) => ({ id })), duration: 220, padding: 0.2, maxZoom: 1.1 });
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
     * While dragging, React Flow writes the node transform itself. Feeding those
     * position changes back into React state re-commits the *previous* frame's
     * position on the next render, so the card visibly jumps back and forward —
     * the "card teleports / disappears" flicker. Only the final change (drag
     * ended) is applied; the store commit rebuilds positions from the project.
     */
    const effective = draggingRef.current
      ? changes.filter((change) => change.type !== 'position' || change.dragging === false)
      : changes;
    if (effective.length) setNodes((current) => applyNodeChanges(effective, current));
    const selections = changes.filter((change) => change.type === 'select');
    if (!selections.length) return;
    const state = useCatenaStore.getState();
    const ids = new Set(state.selection.cardIds);
    for (const change of selections) {
      if (change.type !== 'select') continue;
      if (change.selected) ids.add(change.id);
      else ids.delete(change.id);
    }
    if (ids.size) state.setSelectionCards([...ids]);
    else if (state.selection.kind === 'cards') state.clearSelection();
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
    const dragged = new Set(moved.map((item) => item.id));
    const others = baseRef.current.filter((item) => item.type === 'card' && !dragged.has(item.id) && !item.parentId);
    const result = computeGuides(node, others, 6 / Math.max(viewport.zoom, 0.2));
    return { x: result.snapX ?? node.position.x, y: result.snapY ?? node.position.y };
  };

  const startDrag = (event: unknown, live: CanvasNode[] = []) => {
    draggingRef.current = true;
    const pointer = pointerOf(event);
    const positions = new Map(baseRef.current.map((item) => [item.id, item.position]));
    // React Flow reports the drag start after its activation distance, so the
    // live positions are already a few pixels in. Anchor to those, not to the
    // pre-drag snapshot, or the card lands short of the cursor.
    for (const item of live) positions.set(item.id, item.position);
    dragOrigin.current = pointer ? { ...pointer, positions } : null;
  };

  const commitDrag = (moved: CanvasNode[], pointer: { x: number; y: number } | null) => {
    const origin = pressRef.current ?? dragOrigin.current;
    pressRef.current = null;
    dragOrigin.current = null;
    const delta = origin && pointer
      ? {
        x: (pointer.x - origin.x) / Math.max(viewport.zoom, 0.01),
        y: (pointer.y - origin.y) / Math.max(viewport.zoom, 0.01)
      }
      : null;
    const next: Record<string, XYPosition> = {};
    const base = new Map(baseRef.current.map((item) => [item.id, item]));
    const single = moved.length === 1;
    for (const item of moved) {
      if (item.type === 'group') {
        const initial = base.get(item.id)?.position;
        if (!initial) continue;
        for (const card of project.cards.filter((card) => `group:${card.group}` === item.id)) {
          next[card.id] = { x: card.x + item.position.x - initial.x, y: card.y + item.position.y - initial.y };
        }
      } else if (!item.parentId && delta && origin?.positions.has(item.id)) {
        const start = origin.positions.get(item.id)!;
        const absolute = { x: start.x + delta.x, y: start.y + delta.y };
        next[item.id] = single ? snapToGuides({ ...item, position: absolute }, moved) : absolute;
      } else {
        const parent = item.parentId ? base.get(item.parentId)?.position : undefined;
        next[item.id] = { x: item.position.x + (parent?.x ?? 0), y: item.position.y + (parent?.y ?? 0) };
      }
    }
    draggingRef.current = false;
    applyGuides({ vx: null, hy: null, snapX: null, snapY: null });
    run('card.move', { positions: next });
  };

  const onNodeDrag: OnNodeDrag<CanvasNode> = (_event, node) => {
    if (node.type !== 'card' || node.parentId) {
      applyGuides({ vx: null, hy: null, snapX: null, snapY: null });
      return;
    }
    const others = nodes.filter((item) => item.type === 'card' && item.id !== node.id && !item.parentId);
    applyGuides(computeGuides(node, others, 6 / Math.max(viewport.zoom, 0.2)));
  };

  function showMenu(clientX: number, clientY: number, target: Partial<Menu>) {
    const bounds = root.current?.getBoundingClientRect();
    menuOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenu({ x: Math.max(4, Math.min(clientX - (bounds?.left ?? 0), (bounds?.width ?? 250) - 156)),
      y: Math.max(4, Math.min(clientY - (bounds?.top ?? 0), (bounds?.height ?? 250) - 150)), ...target });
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

  return <CanvasCommands.Provider value={run}>
    <main className="canvas-workspace">
      <LeftSidebar run={run} />
      <div className={`canvas-surface tool-${tool}${spacePan ? ' is-space-panning' : ''}`} ref={root}
        tabIndex={0} aria-label="空间画布" data-testid="canvas-surface" data-workspace-focus onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(CARD_KIND_MIME)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }} onDrop={(event) => {
        const kind = event.dataTransfer.getData(CARD_KIND_MIME);
        if (!Object.hasOwn(CARD_KINDS, kind)) return;
        event.preventDefault();
        run('note.new', { cardKind: kind as keyof typeof CARD_KINDS,
          pos: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }) });
      }} onDoubleClick={(event) => {
        if ((event.target as HTMLElement).classList.contains('react-flow__pane')) {
          run('note.new', { pos: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }) });
        }
      }}>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={canvasNodeTypes} edgeTypes={edgeTypes}
          fitView={fitOnMount} fitViewOptions={{ padding: 0.18, maxZoom: 1 }} minZoom={0.12} maxZoom={2.6}
          zoomOnDoubleClick={false} selectionKeyCode="Shift" multiSelectionKeyCode="Shift"
          selectionMode={SelectionMode.Partial} deleteKeyCode={null}
          panActivationKeyCode={null} panOnDrag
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
          onConnect={(connection) => run('relation.connect', { connection })}
          onNodeClick={(_event, node) => { if (tool === 'connect' && node.type === 'card') run('relation.pickEndpoint', { cardId: node.id }); }}
          onPaneClick={() => { setMenu(null); setPeek(null); }}
          onPaneContextMenu={(event) => openMenu(event)}
          onNodeContextMenu={onNodeMenu}
          onEdgeContextMenu={(event, item) => {
            setPeek(null);
            useCatenaStore.getState().setSelectionEdge(item.id);
            openMenu(event, { edgeId: item.id });
          }}>
          <Background gap={22} color="#d8d5cc" size={1.15} />
        </ReactFlow>
        {guides.vx !== null && <div className="canvas-guide canvas-guide-v" aria-hidden="true"
          style={{ left: guides.vx * viewport.zoom + viewport.x }} />}
        {guides.hy !== null && <div className="canvas-guide canvas-guide-h" aria-hidden="true"
          style={{ top: guides.hy * viewport.zoom + viewport.y }} />}
        <div className="canvas-toolbar" aria-label="画布工具">
          {iconButton('note.new')}
          <span className="canvas-tool-divider" aria-hidden="true" />
          <label>连线 <select aria-label="新建连线类型" data-testid="canvas-relation-type" value={relationType} onChange={(event) =>
            run('relation.toolType', { relationType: event.target.value as RelationType })}>
            {Object.entries(RELATION_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <span className="canvas-tool-divider" aria-hidden="true" />
          {iconButton('history.undo')}{iconButton('history.redo')}
          <span className="canvas-tool-divider" aria-hidden="true" />
          {iconButton('view.zoomOut')}{iconButton('view.zoomIn')}{iconButton('view.fitAll')}
        </div>
        {selection.kind === 'cards' && !editing && <div className="canvas-context-toolbar" aria-label="选区操作">
          <span>已选 {selection.cardIds.length} 张</span>
          {button('card.edit')}{button('projection.open')}{button('group.create')}{button('group.ungroup')}{button('view.fitSelection')}{button('view.focus')}
        </div>}
        {focus && selection.kind !== 'cards' && <div className="canvas-context-toolbar">{button('view.focus')}</div>}
        {!project.cards.some((card) => !card.archived) && <section className="canvas-empty-state" aria-label="空白画布">
          <h1>从一条材料开始</h1>
          <p>点击画布后粘贴文字、链接或图片，也可以双击空白新建笔记。</p>
          <div>
            <button onClick={() => run('note.new')}>新建第一张卡片</button>
            <button disabled={useCatenaStore.getState().switchingProject}
              onClick={() => run('files.create', { projectKind: 'demo', onFileResult: (text, error) => {
                if (error) setPasteError(text);
              } })}>打开示例项目</button>
          </div>
        </section>}
        <div className="canvas-hint">{tool === 'connect' ? (connectionStart ? '选择连线终点 · Esc 退出' : '选择连线起点 · Esc 退出') :
          tool === 'hand' || spacePan ? '拖动平移画布' : '粘贴捕获 · 双击新建 · Shift 框选 · 拖动连接点连线'}</div>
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
            {button('card.edit', { cardId: menu.cardId })}{button('card.trace', { cardId: menu.cardId })}
            {button('card.used', { cardId: menu.cardId })}{button('group.create')}
          </> : menu.edgeId ? button('relation.flip') : <>
            {button('note.new', { pos: flow.screenToFlowPosition({
              x: menu.x + (root.current?.getBoundingClientRect().left ?? 0),
              y: menu.y + (root.current?.getBoundingClientRect().top ?? 0)
            }) })}{button('view.fitAll')}
          </>}
        </div>}
      </div>
      <RightInspector run={run} peek={peek} />
    </main>
  </CanvasCommands.Provider>;
}

export function CatenaCanvas() {
  return <ReactFlowProvider><CanvasSurface /></ReactFlowProvider>;
}
