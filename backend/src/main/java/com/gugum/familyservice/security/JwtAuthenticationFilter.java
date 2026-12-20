package com.gugum.familyservice.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@org.springframework.context.annotation.Profile("!platform")
@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {
    public static final String INVALID_TOKEN_ATTRIBUTE = "gugum.invalid-token";
    public static final String INVALID_TOKEN_HEADER = "X-Gugum-Session-Invalid";

    private final JwtTokenService tokens;
    private final AppUserDetailsService users;
    private final AccountProvisioning provisioning;

    public JwtAuthenticationFilter(
            JwtTokenService tokens, AppUserDetailsService users, AccountProvisioning provisioning) {
        this.provisioning = provisioning;
        this.tokens = tokens;
        this.users = users;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        String authorization = request.getHeader("Authorization");
        if (authorization != null
                && authorization.startsWith("Bearer ")
                && SecurityContextHolder.getContext().getAuthentication() == null) {
            try {
                AppUserPrincipal user =
                        (AppUserPrincipal)
                                users.loadUserByUsername(
                                        tokens.getSubject(authorization.substring(7)));
                if (!user.isEnabled()) {
                    request.setAttribute(INVALID_TOKEN_ATTRIBUTE, Boolean.TRUE);
                    filterChain.doFilter(request, response);
                    return;
                }
                provisioning.ensurePhone(user.user());
                UsernamePasswordAuthenticationToken authentication =
                        new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities());
                authentication.setDetails(
                        new WebAuthenticationDetailsSource().buildDetails(request));
                SecurityContextHolder.getContext().setAuthentication(authentication);
            } catch (JwtTokenService.InvalidTokenException | UsernameNotFoundException ignored) {
                request.setAttribute(INVALID_TOKEN_ATTRIBUTE, Boolean.TRUE);
            }
        }
        filterChain.doFilter(request, response);
    }
}
