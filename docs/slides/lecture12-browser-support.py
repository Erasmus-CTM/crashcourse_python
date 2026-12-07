"""Restore Lecture 12 mouse events for matplotlib-pyodide 0.2.3.

The pinned backend disables its mouse listeners. This small compatibility layer
uses Matplotlib's current event API and leaves other backend versions untouched.
"""


def _canvas_coordinates(canvas, element, event):
    """Translate CSS-scaled browser coordinates to Matplotlib display pixels."""
    rect = element.getBoundingClientRect()
    if rect.width <= 0 or rect.height <= 0:
        return None
    width, height = canvas.get_width_height()
    return (
        (event.clientX - rect.left) * width / rect.width,
        height - (event.clientY - rect.top) * height / rect.height,
    )


def _mouse_button(browser_button):
    # DOM: primary=0, middle=1, secondary=2, back=3, forward=4.
    # Matplotlib: left=1, middle=2, right=3, back=8, forward=9.
    return {0: 1, 1: 2, 2: 3, 3: 8, 4: 9}.get(browser_button)


def install_browser_mouse_events():
    """Install once for the pinned browser backend; return whether it applies."""
    try:
        import matplotlib_pyodide
        from js import document
        from matplotlib.backend_bases import MouseEvent
        from matplotlib_pyodide.browser_backend import FigureCanvasWasm
        from pyodide.ffi.wrappers import add_event_listener, remove_event_listener
    except ImportError:
        return False

    if (getattr(matplotlib_pyodide, "__version__", None) != "0.2.3"
            or FigureCanvasWasm.__module__ != "matplotlib_pyodide.browser_backend"):
        return False
    if getattr(FigureCanvasWasm, "_ctm_mouse_events_installed", False):
        return True

    original_show = FigureCanvasWasm.show
    original_get_element = FigureCanvasWasm.get_element
    original_destroy = FigureCanvasWasm.destroy

    def get_element(self, name):
        element = original_get_element(self, name)
        if element is not None:
            return element
        element_id = self._id + name
        # Quarto builds the output in a detached <figure> before appending it.
        for root in (getattr(self, "_ctm_mouse_root", None),
                     getattr(document, "pyodideMplTarget", None)):
            if root is not None:
                if root.id == element_id:
                    return root
                element = root.querySelector("#" + element_id)
                if element is not None:
                    return element
        return None

    def release_listeners(self):
        state = getattr(self, "_ctm_mouse_state", None)
        if state is None:
            return
        element = state["element"]
        for name, callback in state["listeners"]:
            # The wrapper releases the PyProxy created by add_event_listener.
            remove_event_listener(element, name, callback)
        pointer = state["pointer"]
        if pointer is not None and element.hasPointerCapture(pointer):
            element.releasePointerCapture(pointer)
        element.style.touchAction = state["touch_action"]
        self._ctm_mouse_state = None

    def bind_listeners(self):
        element = self.get_element("rubberband")
        if element is None:
            return
        old_state = getattr(self, "_ctm_mouse_state", None)
        if old_state is not None and old_state["element"] == element:
            return
        release_listeners(self)
        state = {"element": element, "listeners": [], "pointer": None,
                 "button": None, "touch_action": element.style.touchAction}
        self._ctm_mouse_state = state
        element.style.touchAction = "none"

        def emit(name, event, button):
            point = _canvas_coordinates(self, element, event)
            if point is None:
                return
            modifiers = tuple(name for name, attr in (
                ("shift", "shiftKey"), ("ctrl", "ctrlKey"),
                ("alt", "altKey"), ("super", "metaKey")
            ) if getattr(event, attr, False))
            MouseEvent(
                name, self, *point, button=button,
                key="+".join(modifiers) or None,
                dblclick=(name == "button_press_event"
                          and getattr(event, "detail", 0) >= 2),
                guiEvent=event, modifiers=modifiers,
            )._process()

        def press(event):
            if state["pointer"] is not None:
                return
            button = _mouse_button(event.button)
            if button is None:
                return
            state["pointer"], state["button"] = event.pointerId, button
            event.preventDefault()
            element.focus()
            element.setPointerCapture(event.pointerId)
            emit("button_press_event", event, button)

        def move(event):
            if state["pointer"] not in (None, event.pointerId):
                return
            emit("motion_notify_event", event, state["button"])

        def release(event):
            if state["pointer"] != event.pointerId:
                return
            pointer, button = state["pointer"], state["button"]
            state["pointer"], state["button"] = None, None
            emit("button_release_event", event, button)
            if element.hasPointerCapture(pointer):
                element.releasePointerCapture(pointer)

        def context_menu(event):
            event.preventDefault()

        for name, callback in (
            ("pointerdown", press), ("pointermove", move),
            ("pointerup", release), ("pointercancel", release),
            ("lostpointercapture", release), ("contextmenu", context_menu),
        ):
            add_event_listener(element, name, callback)
            state["listeners"].append((name, callback))

    def show(self, *args, **kwargs):
        result = original_show(self, *args, **kwargs)
        self._ctm_mouse_root = self.get_element("")
        bind_listeners(self)
        return result

    def destroy(self, *args, **kwargs):
        root = self.get_element("")
        release_listeners(self)
        self._ctm_mouse_root = None
        # The original destroy assumes a live element in document. Unshown,
        # detached, or already-removed figures need the guarded branch below.
        if root is not None:
            if document.getElementById(self._id) is not None and root.firstChild is not None:
                return original_destroy(self, *args, **kwargs)
            if root.parentNode is not None:
                root.parentNode.removeChild(root)
        return None

    FigureCanvasWasm.get_element = get_element
    FigureCanvasWasm.show = show
    FigureCanvasWasm.destroy = destroy
    FigureCanvasWasm._ctm_mouse_events_installed = True
    return True
