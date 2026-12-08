// The app's icons, from Lucide (@lucide/vue). The exports keep the names the old
// generated MingCute set had, so every call site keeps working; each icon draws at
// 1em and takes the current text colour, like the SVGs it replaces.
import { defineComponent, h, type Component, type DefineComponent } from 'vue';
import {
    ArrowLeftRight, ArrowRight, BadgeCheck, Ban, Bookmark, Check, ChevronRight, CircleCheck, CircleHelp,
    CircleX, Clock, Cloud, Code, Copy, Download, Earth, Eraser, FileInput, FileOutput, Folder,
    FolderOpen, Gauge, Info, Keyboard, Layers, LayoutDashboard, Link, Link2, LoaderCircle, Network,
    PanelBottom, PanelBottomClose, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pause,
    Palette, Pencil, Play, Plug, Plus, QrCode, RefreshCw, Route, Save, Server, Settings, Shield,
    Shuffle, Smartphone, Sparkles, Square, SquareTerminal, ThumbsUp, Trash, Trash2, Wifi, X, Zap,
} from '@lucide/vue';

// One wrapper for every icon: 1em square (the .ic class still sets the same box),
// current text colour, and a stroke a little lighter than Lucide's default 2.
const mk = (icon: Component) => defineComponent({
    name: 'Icon',
    inheritAttrs: false,
    setup(_, { attrs }) {
        return () => h(icon, { size: '1em', strokeWidth: 1.75, 'aria-hidden': 'true', ...attrs });
    },
}) as DefineComponent<{ className?: string }>;

export const AddFilled = mk(Plus);
export const ArrowRightFilled = mk(ArrowRight);
export const BookmarksFilled = mk(Bookmark);
export const CellphoneFilled = mk(Smartphone);
// The rail's subscription doors: layers read as the sets of nodes behind them.
export const Layout4Filled = mk(Layers);
export const LayoutBottomCloseFilled = mk(PanelBottomClose);
export const LayoutBottomLine = mk(PanelBottom);
export const LayoutLeftbarCloseFilled = mk(PanelLeftClose);
export const LayoutLeftbarOpenFilled = mk(PanelLeftOpen);
export const LayoutRightbarCloseFilled = mk(PanelRightClose);
export const LayoutRightbarOpenFilled = mk(PanelRightOpen);
export const CheckCircleFilled = mk(CircleCheck);
export const CheckFilled = mk(Check);
export const ClockFilled = mk(Clock);
export const CloseCircleFilled = mk(CircleX);
export const CloseFilled = mk(X);
export const CloudFilled = mk(Cloud);
export const CodeFilled = mk(Code);
export const CopyFilled = mk(Copy);
export const DashboardFilled = mk(LayoutDashboard);
export const GaugeFilled = mk(Gauge);
// The theme button: a palette says "the look of the window", where the crescent
// it replaced read as a dark-mode switch and changed meaning with the theme.
export const PaletteFilled = mk(Palette);
export const Delete2Filled = mk(Trash2);
export const Delete3Filled = mk(Trash);
export const Download3Filled = mk(Download);
export const EarthFilled = mk(Earth);
export const Edit2Filled = mk(Pencil);
export const EraserFilled = mk(Eraser);
export const FileExportFilled = mk(FileOutput);
export const FileImportFilled = mk(FileInput);
export const FlashFilled = mk(Zap);
export const FolderFilled = mk(Folder);
export const FolderOpenFilled = mk(FolderOpen);
export const ForbidCircleFilled = mk(Ban);
export const InformationFilled = mk(Info);
// 设置导航用的三枚：网络（TUN 网卡）、路线（路由规则）、键盘（快捷键）。
export const KeyboardFilled = mk(Keyboard);
export const NetworkFilled = mk(Network);
export const RouteFilled = mk(Route);
export const LayersFilled = mk(Layers);
export const Link2Filled = mk(Link2);
export const Link3Filled = mk(Link);
export const LoadingFilled = mk(LoaderCircle);
export const PlayFilled = mk(Play);
export const PauseFilled = mk(Pause);
export const PluginFilled = mk(Plug);
export const QrcodeFilled = mk(QrCode);
export const QuestionFilled = mk(CircleHelp);
export const Refresh1Filled = mk(RefreshCw);
export const RightFilled = mk(ChevronRight);
export const SaveFilled = mk(Save);
export const ServerFilled = mk(Server);
export const Settings3Filled = mk(Settings);
export const ShieldFilled = mk(Shield);
// 净度标记：地址通过风控校验（而不是速度快）——两个维度用两个图标。
export const BadgeCheckFilled = mk(BadgeCheck);
export const ShuffleFilled = mk(Shuffle);
export const SparklesFilled = mk(Sparkles);
export const StopFilled = mk(Square);
export const TerminalBoxFilled = mk(SquareTerminal);
export const ThumbUpFilled = mk(ThumbsUp);
export const TransferHorizontalFilled = mk(ArrowLeftRight);
export const WifiFilled = mk(Wifi);
