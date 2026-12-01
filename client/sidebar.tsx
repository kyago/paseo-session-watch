import { type PluginSidebarItemProps, useTranslation } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { getRow, hoverIn, hoverOut, setPopover, setRow, usePopover } from "./popover";
import { hoverProps } from "./web";
import { text } from "./text";

/** One sidebar row with live counts. Hovering it, or clicking it, shows the session list beside it. */
export function SessionsItem({ theme }: PluginSidebarItemProps) {
  const { running, needsInput } = usePopover();
  const { t } = useTranslation(text);
  const ref = useRef<View>(null);
  // Each host with the plugin may draw this row; the shared store follows the one in use.
  const measure = (claim = false) => {
    const row = ref.current;
    if (claim) setRow(row);
    else if (getRow() !== row) return;
    row?.measureInWindow((x, y, width, height) => setPopover({ anchor: { x, y, width, height } }));
  };
  useEffect(() => {
    const row = ref.current;
    if (!getRow()) setRow(row);
    return () => {
      if (getRow() !== row) return;
      setRow(null);
      setPopover({ anchor: null, hover: false });
    };
  }, []);
  return (
    <View
      ref={ref}
      onLayout={() => measure()}
      {...hoverProps(() => {
        measure(true);
        hoverIn();
      }, hoverOut)}
    >
      <SidebarRow
        icon="Activity"
        label={t("sessions")}
        onPress={() => {
          measure(true);
          hoverIn();
        }}
        trailing={
          <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
            {t("running", { n: running })}
            {needsInput ? (
              <Text style={{ color: theme.colors.statusWarning }}> · {t("needsInput", { n: needsInput })}</Text>
            ) : null}
          </Text>
        }
      />
    </View>
  );
}
