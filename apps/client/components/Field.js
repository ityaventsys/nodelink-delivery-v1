import React, { useState, useRef, useEffect } from 'react';
import { View, Text, TextInput, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, typography } from '../lib/theme';
import { extractOtp } from '../lib/otpInput';

export default function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  autoCapitalize = 'none',
  maxLength,
  editable = true,
  onBlur,
  style,
}) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={[styles.wrap, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        style={[
          styles.input,
          focused && styles.inputFocused,
          !editable && styles.inputDisabled,
        ]}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          onBlur?.();
        }}
        placeholder={placeholder}
        placeholderTextColor={colors.subtle}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        maxLength={maxLength}
        editable={editable}
      />
    </View>
  );
}

/**
 * Modern 6-box OTP / PIN input matching rider benchmark standard.
 * Each digit renders in its own distinct box, with active border glow and visible digits.
 */
export function PinField({
  label,
  value,
  onChangeText,
  length = 6,
  mask = false,
  error,
  allowToggleMask = false,
  editable = true,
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

      <Pressable onPress={() => editable && inputRef.current?.focus()} style={styles.pinWrap}>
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

        {/* Hidden full overlay TextInput receiving keystrokes and one-time code SMS autofill */}
        <TextInput
          ref={inputRef}
          value={digits}
          onChangeText={(t) => {
            if (!editable) return;
            const raw = String(t);
            // A single typed digit appends; anything longer is a paste.
            const typed = raw.length === digits.length + 1 && /^\d+$/.test(raw);
            onChangeText(typed ? raw.slice(0, length) : extractOtp(raw, length));
          }}
          keyboardType="number-pad"
          // No maxLength: native truncation would cut a pasted SMS
          // ("Your code is 123456") to its first 6 characters before
          // extractOtp() ever sees the digits. extractOtp caps the value.
          style={styles.pinOverlay}
          caretHidden
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          selectionColor="transparent"
          editable={editable}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
      </Pressable>

      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle" size={14} color={colors.orange} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 16 },
  label: {
    color: colors.charcoal,
    ...typography.caption,
    fontWeight: '700',
    marginBottom: 8,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    fontWeight: '600',
    color: colors.charcoal,
  },
  inputFocused: {
    borderColor: colors.green,
    borderWidth: 1.5,
    backgroundColor: '#F0FDF4',
  },
  inputDisabled: {
    opacity: 0.55,
    backgroundColor: colors.softGray,
  },

  // PinField 6-Box Styles
  pinWrap: { position: 'relative' },
  pinRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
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
    shadowOpacity: 0.03,
    shadowRadius: 3,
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
  pinChar: {
    fontSize: 24,
    fontWeight: '700',
    color: '#94A3B8',
  },
  pinCharFilled: {
    color: colors.charcoal,
  },
  pinOverlay: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.01,
    color: 'transparent',
  },
  pinLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  eyeToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  eyeToggleText: {
    fontSize: 12,
    color: colors.green,
    fontWeight: '600',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  errorText: {
    fontSize: 13,
    color: colors.orange,
    fontWeight: '500',
  },
});
