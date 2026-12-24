declare module "virtual:brinfolio-plugins/library" {
  import type { LibraryPlugin } from "./contracts";
  const plugins: LibraryPlugin[];
  export default plugins;
}

declare module "virtual:brinfolio-plugins/content" {
  import type { ContentPlugin } from "./contracts";
  const plugins: ContentPlugin[];
  export default plugins;
}
