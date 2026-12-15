import { View } from 'react-native';
import type { QuizId } from '@/lib/games/content';
import { useQuizGame, type OnGameComplete } from '@/lib/games/hooks';
import type { RoundContext } from '@/lib/games/round';
import { GameButton, GameCard, GameText, GameResultPanel, LiveMessage, PassageButton, styles, type OpenPassage } from './ui';

type Props = RoundContext & { kind: QuizId; onComplete: OnGameComplete; onOpen: OpenPassage; onRestart: () => void };

export function QuizGame({ kind, onComplete, onOpen, onRestart, ...context }: Props) {
  const game = useQuizGame(kind, onComplete, context);
  if (!game.questions.length) return <GameCard><LiveMessage text="No hay suficientes personajes distintos. Actualiza el contenido y vuelve a intentarlo." /><GameButton label="Reintentar" onPress={onRestart} /></GameCard>;
  if (game.finished) return <GameResultPanel title={`${game.correctCount} de ${game.questions.length} respuestas correctas`} score={game.score} onRestart={onRestart}>
    <GameText muted>Vuelve a las historias de esta partida.</GameText>
    {game.questions.map((question, index) => <View key={question.pair.id} style={styles.column}>
      <GameText>{game.answers[index] === question.answer ? 'Correcta' : `Tu respuesta: ${game.answers[index]} · Respuesta correcta: ${question.answer}`}</GameText>
      {question.character && <GameText muted>Personaje propuesto: {question.character}</GameText>}
      <GameText>{question.pair.left} · {question.pair.right}</GameText>
      <PassageButton passage={question.pair} onOpen={onOpen} />
    </View>)}
  </GameResultPanel>;

  const question = game.question;
  const correct = game.answers[game.index] === question.answer;
  return <View style={styles.column}>
    <LiveMessage text={`Pregunta ${game.index + 1} de ${game.questions.length} · ${game.correctCount} aciertos · ${question.options.length} opciones`} />
    <GameCard>
      <GameText heading>{kind === 'identity' ? '¿De quién habla esta historia?' : '¿Este personaje corresponde a la historia?'}</GameText>
      {question.character && <GameText heading>{question.character}</GameText>}
      <GameText>{question.pair.right}</GameText>
      {question.options.map(option => <GameButton key={option} secondary selected={option === game.answers[game.index]} label={`${option}${game.answered && option === question.answer ? ' · Correcta' : option === game.answers[game.index] ? ' · Tu respuesta' : ''}`} disabled={game.answered} onPress={() => game.answer(option)} />)}
      {game.answered && <>
        <LiveMessage text={`${correct ? '¡Correcto!' : `La respuesta es «${question.answer}».`} ${question.pair.left}: ${question.pair.right}.`} />
        <PassageButton passage={question.pair} onOpen={onOpen} />
        <GameButton label={game.index === game.questions.length - 1 ? 'Ver resultado' : 'Siguiente pregunta'} onPress={game.next} />
      </>}
    </GameCard>
  </View>;
}
