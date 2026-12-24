import { Image } from "expo-image";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Brand, library } from "@/components/Brand";
import { UNREACHABLE } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { forgetPendingLogin, readPendingLogin, rememberPendingLogin } from "@/lib/pendingLogin";
import { display, space, walnut } from "@/lib/theme";

type Step = "email" | "code";

export default function LoginScreen() {
  const wide = useWindowDimensions().width >= 880;

  // If a code was asked for a moment ago, open on the code step: you are probably back from your email.
  const [waitingFor] = useState(() => readPendingLogin());
  const [step, setStep] = useState<Step>(waitingFor ? "code" : "email");
  const [email, setEmail] = useState(waitingFor ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const cleanEmail = email.trim().toLowerCase();
  const emailLooksValid = /^\S+@\S+\.\S+$/.test(cleanEmail);

  async function sendCode() {
    if (!emailLooksValid || busy) return;
    setBusy(true);
    setProblem(null);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email: cleanEmail, type: "sign-in" });
    setBusy(false);
    if (error) {
      setProblem(error.status ? (error.message ?? "Could not send a code.") : UNREACHABLE);
      return;
    }
    rememberPendingLogin(cleanEmail);
    setCode("");
    setStep("code");
  }

  async function logIn() {
    if (code.length < 6 || busy) return;
    setBusy(true);
    setProblem(null);
    const { error } = await authClient.signIn.emailOtp({ email: cleanEmail, otp: code });
    setBusy(false);
    // On success the session changes and the app moves on by itself.
    if (error) setProblem(error.status ? "That code did not work. Check it, or ask for a new one." : UNREACHABLE);
    else forgetPendingLogin();
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <KeyboardAvoidingView behavior="padding" style={styles.layout}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.center} style={wide ? styles.side : styles.form}>
          {!wide ? (
            <View style={styles.cover}>
              <Image source={library} style={StyleSheet.absoluteFill} contentFit="cover" />
              <Brand />
            </View>
          ) : null}
          <View style={styles.card}>
            {wide ? <View style={styles.brand}><Brand size={36} /></View> : null}
            <Text style={styles.title}>{step === "email" ? "Sign in to your journal" : "Check your email"}</Text>

            {step === "email" ? (
              <>
                <Text style={styles.label}>Email</Text>
                <TextInput
                  accessibilityLabel="Email"
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  onSubmitEditing={sendCode}
                  placeholder="you@example.com"
                  placeholderTextColor={walnut.quiet}
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  autoFocus
                  inputMode="email"
                  returnKeyType="send"
                />
                <Button label="Email me a code" onPress={sendCode} disabled={!emailLooksValid} busy={busy} />
              </>
            ) : (
              <>
                <Text style={styles.hint}>
                  If {cleanEmail} has an account, a 6-digit code is on its way. It works for 10 minutes.
                </Text>
                <Text style={styles.label}>Code</Text>
                <TextInput
                  accessibilityLabel="Code"
                  style={[styles.input, styles.codeInput]}
                  value={code}
                  onChangeText={(text) => setCode(text.replace(/\D/g, "").slice(0, 6))}
                  onSubmitEditing={logIn}
                  placeholder="000000"
                  placeholderTextColor={walnut.quiet}
                  autoComplete="one-time-code"
                  autoFocus
                  inputMode="numeric"
                  maxLength={6}
                  returnKeyType="go"
                />
                <Button label="Log in" onPress={logIn} disabled={code.length < 6} busy={busy} />
                <Pressable
                  onPress={() => {
                    forgetPendingLogin();
                    setStep("email");
                    setProblem(null);
                  }}
                  hitSlop={8}
                >
                  <Text style={styles.link}>Use a different email</Text>
                </Pressable>
              </>
            )}

            {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          </View>
        </ScrollView>
        {wide ? <Image source={library} style={styles.scene} contentFit="cover" contentPosition={{ left: "78%" }} /> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Button(props: { label: string; onPress: () => void; disabled: boolean; busy: boolean }) {
  const inactive = props.disabled || props.busy;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={inactive}
      accessibilityRole="button"
      style={({ pressed }) => ({
        backgroundColor: walnut.brass,
        borderRadius: 12,
        paddingVertical: space.md,
        alignItems: "center",
        opacity: inactive ? 0.74 : pressed ? 0.85 : 1,
      })}
    >
      {props.busy ? (
        <ActivityIndicator color={walnut.base} />
      ) : (
        <Text style={{ color: walnut.base, fontSize: 16, fontWeight: "600" }}>{props.label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: walnut.base },
  layout: { flex: 1, flexDirection: "row" },
  center: { flexGrow: 1, justifyContent: "center", alignItems: "center" },
  side: { width: "45%", maxWidth: 660, flexGrow: 0 },
  scene: { flex: 1, backgroundColor: walnut.edge },
  form: { flex: 1 },
  cover: { width: "100%", aspectRatio: 3, backgroundColor: walnut.base, paddingLeft: space.xl, justifyContent: "center" },
  card: { flexGrow: 1, width: "100%", maxWidth: 470, padding: 30, justifyContent: "center", gap: space.md },
  brand: { marginBottom: space.xxl },
  title: { fontFamily: display, fontSize: 31, lineHeight: 37, letterSpacing: -1, color: walnut.ink, marginBottom: space.lg },
  label: { fontSize: 15, fontWeight: "600", color: walnut.quiet },
  hint: { fontSize: 16, lineHeight: 24, color: walnut.quiet, marginBottom: space.sm },
  input: {
    borderWidth: 1, borderColor: "#95724D", backgroundColor: "#413028", color: walnut.ink,
    borderRadius: 11, paddingHorizontal: space.lg, paddingVertical: 14, fontSize: 17,
    ...(Platform.OS === "web" ? { outlineColor: walnut.brass, outlineOffset: 2 } : {}),
  },
  codeInput: { fontSize: 24, letterSpacing: 6, fontVariant: ["tabular-nums"] },
  link: { color: walnut.brass, fontSize: 15, textAlign: "center", paddingVertical: space.sm },
  problem: { color: "#FFB698", fontSize: 15, lineHeight: 21 },
});
