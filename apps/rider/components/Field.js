import React, { useRef, useState, useEffect } from 'react';
import { View, Text, TextInput, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, radius } from '@nodelink/shared';
import { extractOtp } from '../lib/otpInput';

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  secure = false,
  maxLength,
  error,
  prefix,
  icon,
  multiline,
  autoCapitalize = 'none',
  style,
}) {
  const [focused, setFocused] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const isSecure = secure && !showPassword;

  return (
    <View style={[styles.wrap, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View
        style={[
          styles.row,
          multiline && styles.rowMulti,
          focused && styles.rowFocused,
          error ? styles.rowError : null,
        ]}
      >
        {icon ? (
          <View style={styles.iconPrefix}>
            <Ionicons name={icon} size={19} color={focused ? colors.green : colors.muted} />
          </View>
        ) : null}
        {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
        <TextInput
          style={[styles.input, multiline && styles.inputMulti]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="#94A3B8"
          keyboardType={keyboardType}
          secureTextEntry={isSecure}
          maxLength={maxLength}
          multiline={multiline}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          selectionColor={colors.green}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {secure ? (
          <Pressable
            onPress={() => setShowPassword((prev) => !prev)}
            hitSlop={12}
            style={styles.eyeBtn}
          >
            <Ionicons
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color="#64748B"
            />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle" size={14} color={colors.danger} />
          <Text style={styles.error}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function PinField({
  label = 'PIN (6-digit passcode)',
  value,
  onChangeText,
  length = 6,
  error,
  mask = true,
  allowToggleMask = false,
}) {
  const inputRef = useRef(null);
  const [focused, setFocused] = useState(false);
  const [isMasked, setIsMasked] = useState(mask);
  const digits = (value || '').replace(/\D/g, '').slice(0, length);

  useEffect(() => {
    setIsMasked(mask);
  }, [mask]);

  return (
    <View style={styles.wrap}>
      <View style={styles.pinLabelRow}>
        {label ? <Text style={styles.label}>{label}</Text> : null}
        {allowToggleMask ? (
          <Pressable
            onPress={() => setIsMasked((prev) => !prev)}
            hitSlop={10}
            style={styles.eyeToggleBtn}
          >
            <Ionicons
              name={isMasked ? 'eye-outline' : 'eye-off-outline'}
              size={16}
              color={colors.green}
            />
            <Text style={styles.eyeToggleText}>{isMasked ? 'Show' : 'Hide'}</Text>
          </Pressable>
        ) : null}
      </View>
      <Pressable onPress={() => inputRef.current?.focus()} style={styles.pinWrap}>
        <View style={styles.pinRow}>
          {Array.from({ length }).map((_, i) => {
            const isFilled = Boolean(digits[i]);
            const isCurrent = focused && digits.length === i;
            return (
              <View
                key={i}
                style={[
                  styles.pinBox,
                  isFilled && styles.pinBoxFilled,
                  isCurrent && styles.pinBoxActive,
                ]}
              >
                <Text style={[styles.pinChar, isFilled && styles.pinCharFilled]}>
                  {digits[i] ? (isMasked ? '•' : digits[i]) : ''}
                </Text>
              </View>
            );
          })}
        </View>
        {/* Full-size overlay so Android always receives keypresses */}
        <TextInput
          ref={inputRef}
          value={digits}
          onChangeText={(t) => {
            const raw = String(t);
            // A single typed digit appends; anything longer is a paste.
            const typed = raw.length === digits.length + 1 && /^\d+$/.test(raw);
            onChangeText(typed ? raw.slice(0, length) : extractOtp(raw, length));
          }}
          keyboardType="number-pad"
          // No maxLength: native truncation would cut a pasted message
          // ("Your code is 123456") to its first 6 characters before
          // extractOtp() ever sees the digits. extractOtp caps the value.
          style={styles.pinOverlay}
          caretHidden
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          selectionColor="transparent"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
      </Pressable>
      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle" size={14} color={colors.danger} />
          <Text style={styles.error}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    minHeight: 54,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.02,
    shadowRadius: 3,
    elevation: 1,
  },
  rowMulti: { minHeight: 96, alignItems: 'flex-start', paddingVertical: spacing.sm },
  rowError: { borderColor: colors.danger, backgroundColor: '#FEF2F2' },
  rowFocused: {
    borderColor: colors.green,
    backgroundColor: '#FFFFFF',
    shadowColor: colors.green,
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  iconPrefix: {
    marginRight: 10,
  },
  prefix: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.charcoal,
    marginRight: spacing.sm,
  },
  input: { flex: 1, fontSize: 16, color: colors.charcoal, paddingVertical: spacing.md },
  inputMulti: { textAlignVertical: 'top', minHeight: 80 },
  eyeBtn: {
    padding: 6,
    marginLeft: 4,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  error: { fontSize: 13, color: colors.danger, fontWeight: '500' },
  pinWrap: { position: 'relative' },
  pinRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  pinBox: {
    flex: 1,
    height: 58,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.02,
    shadowRadius: 2,
    elevation: 1,
  },
  pinBoxFilled: {
    borderColor: colors.green,
    backgroundColor: '#F0FDF4',
  },
  pinBoxActive: {
    borderColor: colors.green,
    borderWidth: 2,
    backgroundColor: '#FFFFFF',
    shadowColor: colors.green,
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 2,
  },
  pinChar: { fontSize: 24, fontWeight: '700', color: '#94A3B8' },
  pinCharFilled: { color: colors.charcoal },
  pinOverlay: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.02,
    color: 'transparent',
  },
  pinLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  eyeToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  eyeToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.green,
  },
});