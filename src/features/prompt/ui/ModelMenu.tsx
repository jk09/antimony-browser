import { useState } from 'react'
import { modelProviders, type ModelId } from '../../agent/ipc'
import { check, chevronDown, chevronRight } from './icons'

/** The provider of a model and the model, as the prompt's row names them. */
export function modelName(id: ModelId): string {
  for (const { name, models } of modelProviders) {
    const model = models.find((candidate) => candidate.id === id)
    if (model) return `${name} ${model.label}`
  }
  return id
}

/** The models under who makes them; the one in use has its group open. */
export function ModelMenu({ value, onPick }: { value: ModelId; onPick: (id: ModelId) => void }) {
  const [open, setOpen] = useState(
    () => modelProviders.find(({ models }) => models.some((model) => model.id === value))?.name,
  )
  return modelProviders.map(({ name, detail, models }) => (
    <div key={name} role="none">
      <button
        type="button"
        role="menuitem"
        className="prompt-popup-item"
        aria-expanded={open === name}
        aria-label={name}
        onClick={() => setOpen(open === name ? undefined : name)}
      >
        {open === name ? chevronDown : chevronRight}
        <span className="prompt-popup-name">{name}</span>
        <span className="prompt-popup-detail">{detail}</span>
      </button>
      {open === name && (
        <div role="group" aria-label={`${name} models`} className="prompt-popup-nested">
          {models.map((model) => (
            <button
              key={model.id}
              type="button"
              role="menuitemradio"
              aria-checked={model.id === value}
              className="prompt-popup-item"
              title={model.description}
              onClick={() => onPick(model.id)}
            >
              <span className="prompt-popup-mark">{model.id === value && check}</span>
              <span className="prompt-popup-name">{model.label}</span>
              <span className="prompt-popup-detail">{model.description}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  ))
}
