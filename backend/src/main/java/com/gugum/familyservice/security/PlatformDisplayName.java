package com.gugum.familyservice.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import org.springframework.boot.autoconfigure.security.SecurityProperties;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** Optional profile text from the gateway. Never use it for identity or permissions. */
@Component
@Profile("platform")
@Order(SecurityProperties.DEFAULT_FILTER_ORDER - 1)
final class PlatformDisplayName extends OncePerRequestFilter {
    private static final String ATTRIBUTE = PlatformDisplayName.class.getName();

    @Override
    protected void doFilterInternal(
            HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        // Decode only this optional header before the firewall sees UTF-8 bytes as C1 controls.
        // Keep the original request and all of Spring Security's header checks intact.
        request.setAttribute(
                ATTRIBUTE, fromHeaders(Collections.list(request.getHeaders("X-authentik-name"))));
        chain.doFilter(request, response);
    }

    static String get(HttpServletRequest request) {
        return (String) request.getAttribute(ATTRIBUTE);
    }

    private static String fromHeaders(List<String> values) {
        if (values.size() != 1) return null;
        String name = values.getFirst();
        // Tomcat exposes HTTP header octets as Latin-1 characters. Authentik sends UTF-8.
        if (name.chars().allMatch(c -> c <= 255)) {
            try {
                name =
                        StandardCharsets.UTF_8
                                .newDecoder()
                                .decode(ByteBuffer.wrap(name.getBytes(StandardCharsets.ISO_8859_1)))
                                .toString();
            } catch (CharacterCodingException ex) {
                return null;
            }
        }
        if (name.codePoints().anyMatch(PlatformDisplayName::invalidCharacter)) return null;
        name = name.strip();
        return name.length() <= 255 && name.codePoints().anyMatch(Character::isLetterOrDigit)
                ? name
                : null;
    }

    private static boolean invalidCharacter(int c) {
        return c == '@'
                || c == ','
                || c == 0xfffd
                || Character.isISOControl(c)
                || Character.getType(c) == Character.FORMAT
                || Character.getType(c) == Character.SURROGATE
                || Character.getType(c) == Character.LINE_SEPARATOR
                || Character.getType(c) == Character.PARAGRAPH_SEPARATOR;
    }
}
