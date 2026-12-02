// ignore: deprecated_member_use
import 'package:flutter/material.dart';

// Central brand tokens aligned with Radar Promo Brasil visual identity.
// Contrast is checked by the widget accessibility suite.
abstract final class RadarPalette {
  static const ink = Color(0xFF0F1E36);
  static const brand = Color(0xFF1769E0);
  static const brandHover = Color(0xFF1152B8);
  static const sky = Color(0xFF4BA3FF);
  static const heroDeep = Color(0xFF071426);
  static const heroNavy = Color(0xFF0E2340);
  static const green = Color(0xFF087D5B);
  static const promotion = Color(0xFFE85D04);
  static const accent = Color(0xFF38BDF8);
  static const background = Color(0xFFF4F7FB);
  static const line = Color(0xFFDCE4F0);
  static const darkBackground = Color(0xFF091322);
  static const darkSurface = Color(0xFF102036);
  static const darkCard = Color(0xFF152942);
  static const darkLine = Color(0xFF1E3552);
  static const darkText = Color(0xFFF3F7FC);
  static const darkMuted = Color(0xFF9CB1C9);
  static const brandShade = Color(0xFF153257);
  static const muted = Color(0xFF4C607A);
  static const placeholder = Color(0xFF64748B);
  static const categoryTint = Color(0xFFEBF3FF);
  static const imageBackground = Color(0xFFF1F5F9);
  static const savingTint = Color(0xFFE7F7F1);
  static const savingInk = Color(0xFF087D5B);
}

abstract final class RadarLayout {
  static const space = 8.0;
  static const gutter = 16.0;
  static const sectionGap = 24.0;
  static const touchTarget = 48.0;
  static const radius = 16.0;
  static const readingWidth = 840.0;
  static double toolbarHeight(BuildContext context) =>
      56 * MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 2.0);
}

/// App-wide components and typography aligned with Radar Promo Brasil.
abstract final class RadarTheme {
  static final light = _build(Brightness.light);
  static final dark = _build(Brightness.dark);

  static ThemeData _build(Brightness brightness) {
    final isDark = brightness == Brightness.dark;
    final scheme = ColorScheme.fromSeed(
      seedColor: RadarPalette.brand,
      brightness: brightness,
      primary: isDark ? RadarPalette.accent : RadarPalette.brand,
      onPrimary: isDark ? RadarPalette.heroDeep : Colors.white,
      secondary: isDark ? const Color(0xFF34D399) : RadarPalette.savingInk,
      surface: isDark ? RadarPalette.darkSurface : Colors.white,
      onSurface: isDark ? RadarPalette.darkText : RadarPalette.ink,
      onSurfaceVariant: isDark ? RadarPalette.darkMuted : RadarPalette.muted,
    );
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(RadarLayout.radius),
      side: BorderSide(
        color: isDark ? RadarPalette.darkLine : RadarPalette.line,
        width: 1,
      ),
    );
    final base = ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: scheme,
      fontFamily: 'Manrope',
    );
    return base.copyWith(
      scaffoldBackgroundColor: isDark ? RadarPalette.darkBackground : RadarPalette.background,
      textTheme: base.textTheme.copyWith(
        headlineSmall: const TextStyle(fontFamily:'PlusJakartaSans',fontSize: 24, height: 1.25, fontWeight: FontWeight.w800),
        titleLarge: const TextStyle(fontFamily:'PlusJakartaSans',fontSize: 22, height: 1.3, fontWeight: FontWeight.w800),
        titleMedium: const TextStyle(fontFamily: 'Manrope',fontSize: 16, height: 1.4, fontWeight: FontWeight.w700),
        bodyLarge: const TextStyle(fontFamily: 'Manrope',fontSize: 16, height: 1.5),
        bodyMedium: const TextStyle(fontFamily: 'Manrope',fontSize: 14, height: 1.45),
        bodySmall: const TextStyle(fontFamily: 'Manrope',fontSize: 12, height: 1.4),
        labelLarge: const TextStyle(fontFamily: 'Manrope',fontSize: 14, fontWeight: FontWeight.w700),
      ).apply(bodyColor: scheme.onSurface, displayColor: scheme.onSurface),
      dividerColor: isDark ? RadarPalette.darkLine : RadarPalette.line,
      listTileTheme: ListTileThemeData(tileColor: scheme.surface, minLeadingWidth: 40, minVerticalPadding: 10,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: isDark ? RadarPalette.darkLine : RadarPalette.line))),
      chipTheme: base.chipTheme.copyWith(backgroundColor: scheme.surface,
        selectedColor: isDark ? RadarPalette.sky : RadarPalette.ink,
        labelStyle: TextStyle(fontFamily: 'Manrope',fontSize: 12,color: scheme.onSurface),
        secondaryLabelStyle: TextStyle(fontFamily: 'Manrope',fontSize:12,color:isDark?RadarPalette.darkBackground:Colors.white),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
      cardTheme: CardThemeData(
        color: isDark ? RadarPalette.darkSurface : Colors.white,
        elevation: 0,
        shape: shape,
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: isDark ? RadarPalette.darkSurface : Colors.white,
        foregroundColor: scheme.onSurface,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
      ),
      navigationBarTheme: NavigationBarThemeData(
        height: 64,
        labelTextStyle: WidgetStateProperty.resolveWith((states) => TextStyle(fontFamily: 'Manrope',fontSize:11,fontWeight:FontWeight.w700,color:states.contains(WidgetState.selected)?scheme.primary:scheme.onSurfaceVariant)),
        iconTheme: WidgetStateProperty.resolveWith((states) => IconThemeData(size:20,color:states.contains(WidgetState.selected)?scheme.primary:scheme.onSurfaceVariant)),
        backgroundColor: isDark ? RadarPalette.darkSurface : Colors.white,
        indicatorColor: isDark
            ? RadarPalette.brand.withValues(alpha: 0.25)
            : RadarPalette.categoryTint,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: scheme.surface,
        labelStyle: TextStyle(color: scheme.onSurfaceVariant),
        helperStyle: TextStyle(color: scheme.onSurfaceVariant),
        contentPadding: const EdgeInsets.all(RadarLayout.gutter),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: isDark ? RadarPalette.darkLine : RadarPalette.line)),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: isDark ? RadarPalette.darkLine : RadarPalette.line)),
      ),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(
        minimumSize: const Size(48, 48),
        tapTargetSize: MaterialTapTargetSize.padded,
      )),
      outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(
        minimumSize: const Size(48, 48),
        tapTargetSize: MaterialTapTargetSize.padded,
      )),
      textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(
        minimumSize: const Size(48, 48),
        tapTargetSize: MaterialTapTargetSize.padded,
      )),
      iconButtonTheme: const IconButtonThemeData(style: ButtonStyle(
        minimumSize: WidgetStatePropertyAll(Size(48, 48)),
        tapTargetSize: MaterialTapTargetSize.padded,
      )),
      dialogTheme: DialogThemeData(shape: shape, backgroundColor: scheme.surface),
      pageTransitionsTheme: PageTransitionsTheme(builders: {
        for (final entry in const PageTransitionsTheme().builders.entries)
          entry.key: RadarReducedMotionTransitions(entry.value),
      }),
    );
  }
}

/// Delegate to the platform's existing transition unless motion is reduced.
class RadarReducedMotionTransitions extends PageTransitionsBuilder {
  const RadarReducedMotionTransitions(this.delegate);
  final PageTransitionsBuilder delegate;

  @override
  Widget buildTransitions<T>(PageRoute<T> route, BuildContext context,
      Animation<double> animation, Animation<double> secondaryAnimation, Widget child) {
    if (MediaQuery.maybeOf(context)?.disableAnimations ?? false) return child;
    return delegate.buildTransitions(route, context, animation, secondaryAnimation, child);
  }
}
