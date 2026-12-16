/**
 * Copy for the awesome-ai-design-skills READMEs, one entry per language.
 *
 * Each README carries a <!-- LIST:START --> / <!-- LIST:END --> block; everything
 * between the markers is generated (contents, sections, entries), everything outside
 * is hand-written prose. English is the fallback for any missing string.
 *
 * Adding a language: create the README with the markers in place, then add a Locale
 * here. Languages follow the ones the Linkly Pages website supports.
 */

export type ListSlug =
  | "frontend"
  | "review"
  | "design-system"
  | "animation"
  | "slides"
  | "diagrams"
  | "images"
  | "video"
  | "apple"
  | "dataviz"
  | "3d";

export interface Locale {
  code: string;
  /** README path relative to the awesome repo root. */
  file: string;
  contents: string;
  lastUpdated: (date: string) => string;
  titles: Record<ListSlug, string>;
  /** Note for a skill that needs an account with a hosted service; starts with a space where the language puts one between sentences. */
  service: string;
  /** Table headings for each list. The installs column falls back to ClawHub or SkillHub counts, named after the number. */
  columns: { skill: string; about: string; stars: string; installs: string; popularity: string; preview: string };
  viewPreview: string;
}


const EN: Locale = {
  code: "en",
  file: "README.md",
  contents: "Contents",
  lastUpdated: (d) => `Star and install counts are refreshed every week. Last update: ${d}.`,
  titles: {
    frontend: "Websites & Frontend UI",
    review: "Design Review & Polish",
    "design-system": "Design Systems & Brand",
    animation: "Animation & Motion",
    slides: "Slides & Documents",
    diagrams: "Diagrams",
    images: "Images, Posters & Logos",
    video: "Video",
    apple: "Apple-Style & Mobile UI",
    dataviz: "Charts & Data Visualization",
    "3d": "3D",
  },
  service: " Needs an account with a hosted service.",
  columns: { skill: "Skill", about: "What it does", stars: "Stars", installs: "Installs", popularity: "Popularity", preview: "Preview" },
  viewPreview: "View",
};

const ZH: Locale = {
  code: "zh",
  file: "docs/README.zh-CN.md",
  contents: "目录",
  lastUpdated: (d) => `星数和安装量每周更新，最近一次：${d}。`,
  titles: {
    frontend: "网站与前端界面",
    review: "设计评审与打磨",
    "design-system": "设计系统与品牌",
    animation: "动画与动效",
    slides: "幻灯片与文档",
    diagrams: "图示与流程图",
    images: "图片、海报与 Logo",
    video: "视频",
    apple: "Apple 风格与移动端界面",
    dataviz: "图表与数据可视化",
    "3d": "3D 与建模",
  },
  service: "需要第三方服务的账号。",
  columns: { skill: "Skill", about: "用途", stars: "星数", installs: "安装量", popularity: "热度值", preview: "预览" },
  viewPreview: "查看",
};

const JA: Locale = {
  code: "ja",
  file: "docs/README.ja.md",
  contents: "目次",
  lastUpdated: (d) => `スター数とインストール数は毎週更新しています。最終更新：${d}。`,
  titles: {
    frontend: "Webサイトとフロントエンド UI",
    review: "デザインレビューと仕上げ",
    "design-system": "デザインシステムとブランド",
    animation: "アニメーションとモーション",
    slides: "スライドとドキュメント",
    diagrams: "図解とフローチャート",
    images: "画像・ポスター・ロゴ",
    video: "動画",
    apple: "Apple スタイルとモバイル UI",
    dataviz: "グラフとデータ可視化",
    "3d": "3D とモデリング",
  },
  service: "外部サービスのアカウントが必要です。",
  columns: { skill: "スキル", about: "できること", stars: "スター", installs: "インストール", popularity: "人気度", preview: "プレビュー" },
  viewPreview: "見る",
};

const ES: Locale = {
  code: "es",
  file: "docs/README.es.md",
  contents: "Contenido",
  lastUpdated: (d) => `Las estrellas y las instalaciones se actualizan cada semana. Última actualización: ${d}.`,
  titles: {
    frontend: "Sitios web e interfaces frontend",
    review: "Revisión y pulido de diseño",
    "design-system": "Sistemas de diseño y marca",
    animation: "Animación y movimiento",
    slides: "Diapositivas y documentos",
    diagrams: "Diagramas",
    images: "Imágenes, pósteres y logotipos",
    video: "Vídeo",
    apple: "Estilo Apple e interfaces móviles",
    dataviz: "Gráficos y visualización de datos",
    "3d": "3D y modelado",
  },
  service: " Requiere una cuenta en un servicio externo.",
  columns: { skill: "Skill", about: "Qué hace", stars: "Estrellas", installs: "Instalaciones", popularity: "Popularidad", preview: "Vista previa" },
  viewPreview: "Ver",
};

const FR: Locale = {
  code: "fr",
  file: "docs/README.fr.md",
  contents: "Sommaire",
  lastUpdated: (d) => `Les étoiles et les installations sont mises à jour chaque semaine. Dernière mise à jour : ${d}.`,
  titles: {
    frontend: "Sites web et interfaces frontend",
    review: "Revue et finition du design",
    "design-system": "Systèmes de design et marque",
    animation: "Animation et motion design",
    slides: "Présentations et documents",
    diagrams: "Diagrammes",
    images: "Images, affiches et logos",
    video: "Vidéo",
    apple: "Style Apple et interfaces mobiles",
    dataviz: "Graphiques et visualisation de données",
    "3d": "3D et modélisation",
  },
  service: " Nécessite un compte sur un service externe.",
  columns: { skill: "Skill", about: "Ce qu’il fait", stars: "Étoiles", installs: "Installations", popularity: "Popularité", preview: "Aperçu" },
  viewPreview: "Voir",
};

const RU: Locale = {
  code: "ru",
  file: "docs/README.ru.md",
  contents: "Содержание",
  lastUpdated: (d) => `Звёзды и установки обновляются каждую неделю. Последнее обновление: ${d}.`,
  titles: {
    frontend: "Сайты и фронтенд-интерфейсы",
    review: "Ревью и полировка дизайна",
    "design-system": "Дизайн-системы и бренд",
    animation: "Анимация и моушн",
    slides: "Слайды и документы",
    diagrams: "Диаграммы",
    images: "Изображения, постеры и логотипы",
    video: "Видео",
    apple: "Стиль Apple и мобильные интерфейсы",
    dataviz: "Графики и визуализация данных",
    "3d": "3D и моделирование",
  },
  service: " Нужен аккаунт во внешнем сервисе.",
  columns: { skill: "Навык", about: "Что делает", stars: "Звёзды", installs: "Установки", popularity: "Популярность", preview: "Просмотр" },
  viewPreview: "Открыть",
};

export const LOCALES: readonly Locale[] = [EN, ZH, JA, ES, FR, RU];
