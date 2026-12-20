package com.gugum.familyservice.security;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import org.springframework.boot.autoconfigure.security.SecurityProperties;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** Optional profile text from the gateway. Never use it for identity or permissions. */
@Component
@Profile("platform")
final class PlatformDisplayName extends OncePerRequestFilter {
    private static final String HEADER = "X-authentik-name";
    private static final String ATTRIBUTE = PlatformDisplayName.class.getName();

    @Bean
    FilterRegistrationBean<PlatformDisplayName> platformDisplayNameRegistration() {
        var registration = new FilterRegistrationBean<>(this);
        registration.setOrder(SecurityProperties.DEFAULT_FILTER_ORDER - 1);
        registration.setDispatcherTypes(DispatcherType.REQUEST, DispatcherType.ERROR);
        return registration;
    }

    @Override
    protected boolean shouldNotFilterErrorDispatch() {
        // Tomcat starts error dispatch with the original headers, even after a CSRF denial.
        return false;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        var values = Collections.list(request.getHeaders(HEADER));
        request.setAttribute(ATTRIBUTE, fromHeaders(values));
        // MVC enumerates headers during model and JSON binding. Consume the optional name here
        // so its raw UTF-8 bytes cannot look like C1 controls to Spring Security's firewall.
        chain.doFilter(values.isEmpty() ? request : new WithoutDisplayName(request), response);
    }

    private static final class WithoutDisplayName extends HttpServletRequestWrapper {
        WithoutDisplayName(HttpServletRequest request) {
            super(request);
        }

        @Override
        public String getHeader(String name) {
            return HEADER.equalsIgnoreCase(name) ? null : super.getHeader(name);
        }

        @Override
        public Enumeration<String> getHeaders(String name) {
            return HEADER.equalsIgnoreCase(name)
                    ? Collections.emptyEnumeration()
                    : super.getHeaders(name);
        }

        @Override
        public Enumeration<String> getHeaderNames() {
            var names = Collections.list(super.getHeaderNames());
            names.removeIf(HEADER::equalsIgnoreCase);
            return Collections.enumeration(names);
        }

        @Override
        public long getDateHeader(String name) {
            return HEADER.equalsIgnoreCase(name) ? -1 : super.getDateHeader(name);
        }

        @Override
        public int getIntHeader(String name) {
            return HEADER.equalsIgnoreCase(name) ? -1 : super.getIntHeader(name);
        }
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
