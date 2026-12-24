import { Avatar } from "@monorise-team/mobile/ui";
import type { ComponentProps } from "react";
import { View } from "react-native";

/** Avatar w wierszu z tą samą nazwą obok; czytnik ekranu czyta ją raz, z tytułu wiersza. */
export function RowAvatar(props: ComponentProps<typeof Avatar>) {
  return (
    <View aria-hidden>
      <Avatar {...props} />
    </View>
  );
}
