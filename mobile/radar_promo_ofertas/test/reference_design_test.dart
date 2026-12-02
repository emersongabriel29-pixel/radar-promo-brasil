import 'dart:async';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:radar_promo_ofertas/main.dart';
import 'package:radar_promo_ofertas/models/offer.dart';
import 'package:radar_promo_ofertas/design/reference_components.dart';
import 'package:radar_promo_ofertas/design/radar_theme.dart';

void main() {
  test('reference body typography keeps bundled family after theme overrides', () {
    for (final theme in [RadarTheme.light, RadarTheme.dark]) {
      for (final style in [theme.textTheme.bodyLarge,theme.textTheme.bodyMedium,theme.textTheme.bodySmall,theme.textTheme.labelLarge,theme.textTheme.titleMedium]) {
        expect(style?.fontFamily, 'Manrope');
      }
      expect(theme.textTheme.titleLarge?.fontFamily, 'PlusJakartaSans');
    }
  });
  testWidgets('reference card puts the coupon below price and preserves direct affiliate URL', (tester) async {
    tester.view.physicalSize = const Size(393, 852);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    const raw='https://example.invalid/p?aff=x&subid=a%2Fb&tag=keep';
    final pending=Completer<bool>();
    Uri? opened;
    var calls=0;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: OfferCard(
      offer: Offer.fromJson({'id':'reference','title':'Produto de teste','source':'Amazon','currentPrice':80,'originalPrice':100,'couponCode':'TESTE20','affiliateUrl':raw}),
      favorite:false,onFavorite:(){},onTap:(){},onCopyCoupon:(){},onCreateAlert:(){},
      offerOpener:(uri,mode){opened=uri;calls++;return pending.future;},
    ))));
    await tester.pumpAndSettle();
    expect(find.byType(ReferenceCoupon), findsOneWidget);
    final price=find.textContaining('80,00');
    expect(tester.getTopLeft(find.byType(ReferenceCoupon)).dy,greaterThan(tester.getTopLeft(price).dy));
    expect(find.text('Ver detalhes'),findsOneWidget);
    await tester.tap(find.text('Ir para loja'));
    await tester.pump();
    expect(opened.toString(),raw);
    expect(calls,1);
    expect(find.text('Abrindo...'),findsOneWidget);
    pending.complete(true);
    await tester.pumpAndSettle();
    expect(find.text('Ir para loja'),findsOneWidget);
    expect(tester.takeException(),isNull);
  });
}
