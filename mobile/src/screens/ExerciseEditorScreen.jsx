/**
 * ExerciseEditorScreen — marco de `ExerciseEditorInline`.
 *
 * Era un `Modal` `pageSheet` dentro de `SessionEditorScreen`: entraba desde
 * abajo como una hoja pero se comportaba como pantalla (cabecera con título,
 * desplegable y "Aceptar", scroll propio y sus propios `DragSheet` dentro), y
 * `presentationStyle` es solo de iOS, así que en Android ya salía a pantalla
 * completa. Ahora es una pantalla del stack como su gemela
 * `CustomExerciseScreen`, que es el mismo editor para el alta en librería.
 */
import { useState, useRef } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Reanimated from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { useStore } from '../../store/useStore';
import { useThemedStyles } from '../useTheme';
import { spacing } from '../theme';
import ScreenHeader from '../components/ui/ScreenHeader';
import AnchoredList, { ListButton } from '../components/ui/AnchoredList';
import { useEditorExit } from '../hooks/useEditorExit';
import { useEditorFold } from '../hooks/useEditorFold';
import { deleteWithUndo } from '../hooks/useEditorDraft';
import { useSiblingSwipe, SwipeLockContext } from '../hooks/useSiblingSwipe';
import { useAnchoredList } from '../hooks/useAnchoredList';
import ExerciseEditorInline from '../components/editor/ExerciseEditorInline';
import { sessionTag } from '../utils/editorIdentity';
import { slotNumber } from '../utils/sessionSlots';

export default function ExerciseEditorScreen({ navigation, route }) {
  const { templateId, exerciseId: initialExerciseId } = route.params ?? {};
  const { t }  = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const { done } = useEditorExit(navigation, templateId);
  const { folded, onScroll, onCardLayout, cardH } = useEditorFold();

  // El ejercicio abierto es estado local (no parámetro de ruta) para que la
  // lista, el anterior/siguiente y el swipe salten a otro sin apilar pantallas.
  const [exerciseId, setExerciseId] = useState(initialExerciseId);

  // Contador de saltos: es la `key` del editor y sube en CADA salto. Si
  // dependiera del id, saltar a un ejercicio con la misma configuración no
  // remontaría el editor y se quedaría con las series del anterior.
  const [swap, setSwap] = useState(0);
  const btnRef    = useRef(null);   // el botón «n/N»: de él cuelga la lista
  const belowRef  = useRef(null);   // el hueco bajo la cabecera: de él, con el título plegado
  const rootRef   = useRef(null);   // el contenedor donde se pinta la lista
  const list      = useAnchoredList(rootRef);

  function selectExercise(id) {
    setExerciseId(id);
    setSwap((n) => n + 1);
    // El editor nuevo trae su propio scroll, arriba del todo: la cabecera se despliega.
    onScroll({ nativeEvent: { contentOffset: { y: 0 } } });
  }

  const template        = useStore((s) => s.sessionTemplates[templateId]);
  const exerciseLibrary = useStore((s) => s.exerciseLibrary);
  const customExercises = useStore((s) => s.customExercises);
  const removeExercise  = useStore((s) => s.removeExercise);

  const allExercises = { ...exerciseLibrary, ...customExercises };
  const exercises    = template?.exercises ?? [];
  const index        = exercises.findIndex((ex) => ex.exerciseId === exerciseId);
  const exConfig     = index >= 0 ? exercises[index] : null;
  const nameOf       = (id) => allExercises[id]?.name ?? id;
  const prevId       = exercises[index - 1]?.exerciseId ?? null;
  const nextId       = exercises[index + 1]?.exerciseId ?? null;
  const sw           = useSiblingSwipe({ prevId, nextId, onChange: selectExercise, awaitLayout: true });

  // Al borrar, el ejercicio se va del store antes de que acabe la animación de
  // salida: durante ese instante la pantalla que se aleja va vacía. Lo mismo
  // que hacía el modal, que directamente se desmontaba.
  if (!exConfig) return null;

  const def     = allExercises[exerciseId];
  const many    = exercises.length > 1;
  // «01 · Sesión A»: el número es el que lleva en la lista de la sesión.
  const eyebrow = t('editor.idExercise', { n: slotNumber(template, { exerciseId }) ?? '', where: sessionTag(template, t) });

  return (
    <SafeAreaView ref={rootRef} collapsable={false} edges={['top', 'bottom']} style={styles.safe}>
      <ScreenHeader
        onBack={() => navigation.goBack()}
        editor={{ backLabel: sessionTag(template, t), onSave: done, folded }}
        eyebrow={eyebrow}
        title={def?.name ?? exerciseId}
        onTitlePress={many ? () => list.open(belowRef, 4) : undefined}
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View ref={belowRef} collapsable={false} style={styles.flex}>
          <View style={styles.flex} {...sw.panHandlers}>
            <Reanimated.View style={[styles.flex, sw.slideStyle]}>
                {/* `key`: el editor carga toda su configuración en el montaje
                    (`computeInitial`), así que saltar a otro ejercicio tiene que
                    REMONTARLO — si no, cambia el título pero se queda con las
                    series/descanso del anterior. Al desmontar se vuelca lo que
                    hubiera pendiente del viejo. El scroll, el pie y la hoja de la
                    serie son suyos (P26-02). */}
                <SwipeLockContext.Provider value={sw.lockRef}>
                  <View key={swap} style={styles.flex} onLayout={sw.onContentLayout}>
                    <ExerciseEditorInline
                      templateId={templateId}
                      exConfig={exConfig}
                      def={def}
                      nextName={nextId ? nameOf(nextId) : null}
                      eyebrow={eyebrow}
                      onCardLayout={onCardLayout}
                      onScroll={onScroll}
                      onNext={() => sw.go(1)}
                      // Botón de lista en la esquina de la tarjeta: la lista cuelga justo debajo.
                      corner={many ? (
                        <ListButton
                          ref={btnRef}
                          n={index + 1}
                          total={exercises.length}
                          label={t('editor.goToExercise')}
                          onPress={() => list.open(btnRef, cardH.current - spacing.lg + spacing.sm)}
                        />
                      ) : undefined}
                      // `replace` y no `navigate`: al elegir el sustituto el selector hace
                      // `goBack`, y volver a un editor cuyo ejercicio ya no existe no
                      // tiene sentido — se sale a la sesión, igual que hacía el modal.
                      onSubstitute={() => navigation.replace('ExerciseSelector', {
                        templateId, currentExerciseId: exerciseId, existingPatterns: [],
                      })}
                      // Unilateral / ejercicio único lo cambian por otro. Sin remontar el
                      // editor (sin `selectExercise`): la hoja Variante sigue abierta y no
                      // hay salto (QA P44).
                      onIdentityChange={setExerciseId}
                      onDelete={() => {
                        navigation.goBack();
                        deleteWithUndo({
                          kind: 'template', id: templateId, label: t('editor.toastUndo'),
                          msg: t('editor.toastExDeleted', { name: nameOf(exerciseId) }),
                          remove: () => removeExercise(templateId, exerciseId),
                        });
                      }}
                    />
                  </View>
                </SwipeLockContext.Provider>
            </Reanimated.View>
          </View>
        </View>
      </KeyboardAvoidingView>

      <AnchoredList
        top={list.top}
        items={exercises.map((ex) => ({
          id: ex.exerciseId, num: slotNumber(template, { exerciseId: ex.exerciseId }), label: nameOf(ex.exerciseId),
        }))}
        currentId={exerciseId}
        onSelect={(id) => {
          list.close();
          const to = exercises.findIndex((ex) => ex.exerciseId === id);
          if (to !== index) sw.go(to > index ? 1 : -1, id);
        }}
        onClose={list.close}
      />
    </SafeAreaView>
  );
}

const makeStyles = (th) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: th.colors.bg },
  flex: { flex: 1 },
});
