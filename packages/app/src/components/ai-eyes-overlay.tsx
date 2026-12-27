// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createMemo, Show } from "solid-js"
import { useSync } from "@/context/sync"
import { useParams } from "@solidjs/router"

/** The session's overlay: on while the session in the route is working. */
export function AIEyesOverlay() {
  const sync = useSync()
  const params = useParams()
  const active = createMemo(() => {
    const id = params.id
    if (!id) return false
    const status = sync().data.session_status[id]
    if (!status) return false
    return status.type !== "idle"
  })
  return <AIEyesBackdrop active={active()} />
}

/**
 * The same wash, driven by any source, so a cloud conversation can show it too.
 *
 * It used to play a looping full-screen video behind the chat. A video that keeps
 * decoding while the agent streams tokens costs a decode thread and a compositing
 * layer on every frame, which on a laptop is the difference between smooth and
 * stuck. The same "work is happening" reading is carried by the shared grain — the
 * material the settings panel and the sidebar already use — a little stronger
 * while the turn runs. Nothing to decode, nothing to composite.
 */
export function AIEyesBackdrop(props: { active: boolean }) {
  return (
    <Show when={props.active}>
      <div
        aria-hidden="true"
        class="zy-grain pointer-events-none absolute inset-0"
        style={{ "z-index": "5", "--zy-tex-opacity": "0.09" }}
      />
    </Show>
  )
}
