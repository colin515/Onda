"""Read the active GTK 3 palette and watch the Cinnamon desktop for changes."""

import json
import sys
import gi

gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk, Pango


def rgb(color):
    return "#" + "".join(
        f"{round(255 * component):02x}"
        for component in (color.red, color.green, color.blue)
    )


def palette():
    window = Gtk.Window()
    context = window.get_style_context()
    settings = Gtk.Settings.get_default()
    font = Pango.FontDescription.from_string(settings.props.gtk_font_name)
    result = {"font": font.get_family(), "name": settings.props.gtk_theme_name}
    if font.get_size():
        result["size"] = (
            font.get_size()
            / Pango.SCALE
            * (1 if font.get_size_is_absolute() else 96 / 72)
        )
    for key, aliases in {
        "accent": ("theme_selected_bg_color", "selected_bg_color", "accent_bg_color"),
        "bg": ("theme_bg_color", "window_bg_color"),
        "card": ("theme_base_color", "view_bg_color"),
        "text": ("theme_fg_color", "window_fg_color"),
        "line": ("borders", "unfocused_borders"),
    }.items():
        for alias in aliases:
            ok, color = context.lookup_color(alias)
            if ok and color.alpha >= 0.98:
                result[key] = rgb(color)
                break
    window.destroy()
    return result


def main():
    if not Gtk.init_check()[0]:
        return
    previous = None

    def publish():
        nonlocal previous
        value = palette()
        if value != previous:
            print(json.dumps(value), flush=True)
            previous = value
        return False

    publish()
    if "--once" in sys.argv:
        return
    settings = Gtk.Settings.get_default()
    for prop in (
        "gtk-theme-name",
        "gtk-application-prefer-dark-theme",
        "gtk-font-name",
    ):
        settings.connect("notify::" + prop, lambda *_: GLib.idle_add(publish))
    Gtk.main()


if __name__ == "__main__":
    main()
