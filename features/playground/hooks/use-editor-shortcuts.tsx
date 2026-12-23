"use client"

import { useEffect } from "react"

interface EditorShortcuts {
  onSave?: () => void
  onSaveAll?: () => void
  onNewFile?: () => void
  onCloseFile?: () => void
  onFind?: () => void
  onReplace?: () => void
  onToggleTerminal?: () => void
  onTogglePreview?: () => void
  onFormatDocument?: () => void
  onGoToLine?: () => void
  onDuplicate?: () => void
  onComment?: () => void
}

export function useEditorShortcuts(shortcuts: EditorShortcuts) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const { ctrlKey, metaKey, shiftKey, altKey, key } = event
      const isModifier = ctrlKey || metaKey

      if (!isModifier) return

      // Only swallow a key combination when a handler is registered for it,
      // so Monaco and the browser keep their own shortcuts (find, go to line…).
      const run = (handler?: () => void) => {
        if (!handler) return
        event.preventDefault()
        handler()
      }

      switch (key.toLowerCase()) {
        case "s":
          run(shiftKey ? shortcuts.onSaveAll : shortcuts.onSave)
          break
        case "n":
          if (!shiftKey && !altKey) run(shortcuts.onNewFile)
          break
        case "w":
          run(shortcuts.onCloseFile)
          break
        case "f":
          run(shiftKey ? shortcuts.onReplace : shortcuts.onFind)
          break
        case "`":
          run(shortcuts.onToggleTerminal)
          break
        case "p":
          if (shiftKey) run(shortcuts.onTogglePreview)
          break
        case "i":
          if (shiftKey && altKey) run(shortcuts.onFormatDocument)
          break
        case "g":
          if (!shiftKey && !altKey) run(shortcuts.onGoToLine)
          break
        case "d":
          if (shiftKey) run(shortcuts.onDuplicate)
          break
        case "/":
          if (!shiftKey && !altKey) run(shortcuts.onComment)
          break
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [shortcuts])
}