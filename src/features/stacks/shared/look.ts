// Stacks' colours and icons: validation and defaults. Pure: no electron, Node or React imports.
import { stackColors, stackIcons, type Stack, type StackColor, type StackIconName } from '../ipc'

export const isStackColor = (value: unknown): value is StackColor =>
  (stackColors as readonly unknown[]).includes(value)

export const isStackIcon = (value: unknown): value is StackIconName =>
  (stackIcons as readonly unknown[]).includes(value)

type Look = Pick<Stack, 'color' | 'icon'>
export type LookedStack<T extends Look = Stack> = T & Required<Look>

/** The option the fewest `used` have, the first of the list on a tie. */
function leastUsed<T>(options: readonly T[], used: readonly unknown[]): T {
  const count = (option: T) => used.filter((value) => value === option).length
  return options.reduce((best, option) => (count(option) < count(best) ? option : best))
}

/**
 * Fills in a missing colour or icon, so that stacks look as different from the `others` as
 * possible: the least used colour, then the least used icon no other stack has in that colour.
 * What the stack already has stays.
 */
export function giveLook<T extends Look>(stack: T, others: Iterable<Look>): LookedStack<T> {
  const rest = [...others].filter((other) => other !== stack)
  const color = (stack.color ??= leastUsed(
    stackColors,
    rest.map((other) => other.color),
  ))
  if (stack.icon === undefined) {
    const free = stackIcons.filter(
      (icon) => !rest.some((other) => other.color === color && other.icon === icon),
    )
    stack.icon = leastUsed(
      free.length > 0 ? free : stackIcons,
      rest.map((other) => other.icon),
    )
  }
  return stack as LookedStack<T>
}
