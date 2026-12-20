import { Button } from './Button'
import { TextField } from './TextField'

/**
 * Editor for a list of short strings (skills, interests, roles), following
 * the prize-rows pattern from the admin hackathon form. Values are kept as
 * typed; blank rows are dropped by the caller on save.
 */

type StringListEditorProps = {
  label: string
  values: string[]
  onChange: (values: string[]) => void
  error?: string
  hint?: string
  addLabel?: string
  itemPlaceholder?: string
}

export function StringListEditor({
  label,
  values,
  onChange,
  error,
  hint,
  addLabel = 'Add item',
  itemPlaceholder = 'Add a detail',
}: StringListEditorProps) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-warm-white">{label}</legend>
      {values.map((value, index) => (
        <div key={index} className="flex items-start gap-2">
          <TextField
            hideLabel
            label={`${label} ${index + 1}`}
            placeholder={itemPlaceholder}
            value={value}
            onChange={(event) => {
              const next = values.map((item, i) => (i === index ? event.target.value : item))
              onChange(next)
            }}
            className="flex-1"
          />
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => onChange(values.filter((_, i) => i !== index))}
          >
            Remove
          </Button>
        </div>
      ))}
      {error && <p className="text-sm text-coral">{error}</p>}
      {!error && hint && <p className="text-xs text-grey">{hint}</p>}
      <div>
        <Button variant="outline" size="sm" onClick={() => onChange([...values, ''])}>
          {addLabel}
        </Button>
      </div>
    </fieldset>
  )
}
