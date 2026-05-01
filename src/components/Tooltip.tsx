import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface HelpTipProps {
  content: ReactNode
}

type TooltipPlacement = 'top' | 'bottom'

const TOOLTIP_MARGIN_PX = 12

export function HelpTip({ content }: HelpTipProps) {
  const id = useId()
  const anchorRef = useRef<HTMLSpanElement>(null)
  const closeTimerRef = useRef<number | null>(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0, placement: 'top' as TooltipPlacement })

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const showTooltip = useCallback(() => {
    cancelClose()
    setOpen(true)
  }, [cancelClose])

  const scheduleClose = useCallback(() => {
    cancelClose()
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 140)
  }, [cancelClose])

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current
    if (!anchor) return

    const rect = anchor.getBoundingClientRect()
    const tooltipWidth = Math.max(180, Math.min(420, window.innerWidth - TOOLTIP_MARGIN_PX * 2))
    const minLeft = TOOLTIP_MARGIN_PX + tooltipWidth / 2
    const maxLeft = window.innerWidth - TOOLTIP_MARGIN_PX - tooltipWidth / 2
    const left = Math.min(Math.max(rect.left + rect.width / 2, minLeft), maxLeft)
    const placement: TooltipPlacement = rect.top > 118 ? 'top' : 'bottom'

    setPosition({
      left,
      placement,
      top: placement === 'top' ? rect.top : rect.bottom,
    })
  }, [])

  useLayoutEffect(() => {
    if (!open) return

    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)

    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open, updatePosition])

  useLayoutEffect(() => () => cancelClose(), [cancelClose])

  return (
    <>
      <span
        ref={anchorRef}
        className="help-tip"
        tabIndex={0}
        aria-label="Show help"
        aria-describedby={open ? id : undefined}
        onMouseEnter={showTooltip}
        onMouseLeave={scheduleClose}
        onFocus={showTooltip}
        onBlur={scheduleClose}
      >
        <span className="help-tip-symbol" aria-hidden="true">?</span>
      </span>
      {open && typeof document !== 'undefined'
        ? createPortal(
            <span
              id={id}
              className="tooltip-bubble"
              data-placement={position.placement}
              role="tooltip"
              style={{ left: position.left, top: position.top }}
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
              onFocus={cancelClose}
              onBlur={scheduleClose}
            >
              {content}
            </span>,
            document.body,
          )
        : null}
    </>
  )
}

export function LabelWithHelp({ label, tooltip }: { label: string; tooltip?: ReactNode }) {
  if (!tooltip) return <span>{label}</span>

  return (
    <span className="label-with-help">
      <span>{label}</span>
      <HelpTip content={tooltip} />
    </span>
  )
}

export function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}
