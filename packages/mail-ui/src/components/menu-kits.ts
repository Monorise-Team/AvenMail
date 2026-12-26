import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@monorise-team/ui";

export type MenuKind = "context" | "dropdown";

interface MenuKit {
  Item: typeof ContextMenuItem | typeof MenuItem;
  Separator: typeof ContextMenuSeparator | typeof MenuSeparator;
  Sub: typeof ContextMenuSub | typeof MenuSub;
  SubTrigger: typeof ContextMenuSubTrigger | typeof MenuSubTrigger;
  SubContent: typeof ContextMenuSubContent | typeof MenuSubContent;
}

/** Te same działania w menu pod prawym przyciskiem i w menu rozwijanym. */
export const MENU_KITS: Record<MenuKind, MenuKit> = {
  context: {
    Item: ContextMenuItem,
    Separator: ContextMenuSeparator,
    Sub: ContextMenuSub,
    SubTrigger: ContextMenuSubTrigger,
    SubContent: ContextMenuSubContent,
  },
  dropdown: {
    Item: MenuItem,
    Separator: MenuSeparator,
    Sub: MenuSub,
    SubTrigger: MenuSubTrigger,
    SubContent: MenuSubContent,
  },
};
