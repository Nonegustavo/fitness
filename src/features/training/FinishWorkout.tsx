import { celebrate } from '../../components/celebrate'
import { Confirm } from '../../components/Modal'
import type { WorkoutSession } from '../../db/types'
import { stopRest } from './restTimer'
import { cancelSetTimer } from './setTimer'
import { finishWorkout } from './training'

/** Asks before ending the workout, saying what is left out of it. */
export function FinishWorkout({ session, onClose }: { session: WorkoutSession; onClose: () => void }) {
  const pending = session.exercises.reduce((total, exercise) => total + exercise.sets.filter((set) => !set.done).length, 0)
  return (
    <Confirm
      title="Finalizar treino?"
      message={
        pending > 0
          ? `${pending === 1 ? '1 série não marcada será descartada' : `${pending} séries não marcadas serão descartadas`}.`
          : 'Todas as séries foram marcadas. Bom treino!'
      }
      confirmLabel="Finalizar"
      onClose={onClose}
      onConfirm={() => {
        stopRest()
        cancelSetTimer(session.id)
        void finishWorkout(session.id).then(celebrate)
      }}
    />
  )
}
